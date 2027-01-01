// Which driver must collect which dustbin. A dustbin given to a driver is locked to that
// driver until it is collected: it is one row in the "assignments" table, and its ID is
// that table's primary key, so a second driver can never get it as well.
import { db, inTransaction } from "../database/db.js";
import { DEPOT, HEARTBEAT_LATE_SECONDS, SHIFT_BREAK_HOURS, UNLOAD_MINUTES } from "../config.js";
import { AppError } from "../middleware/errorHandler.js";
import { assignRoutesToOnlineDrivers, assignTogether, canTake, explainLeft, fullestFirst, measure } from "./dispatch.js";
import { HELD, isHeld } from "./flagService.js";
import { checkedLoad, limitOf, trucksFor, truckOf, typesOf } from "./loadService.js";
import { predictLevel, speedOf } from "./predictionService.js";
import { travel } from "./roadService.js";
import { withOverdue } from "./overdueService.js";
import { tellDriver } from "./smsService.js";
import { getSetting } from "./settingsService.js";

export const ownerOf = (binId) =>
  db.prepare("SELECT driverId FROM assignments WHERE binId = ?").get(binId)?.driverId ?? null;

// A driver's dustbins, in visit order.
export const stopsOf = (driverId) =>
  db.prepare("SELECT bins.* FROM assignments JOIN bins ON bins.id = binId WHERE driverId = ? ORDER BY position, assignedAt").all(driverId).map(withOverdue);

export const completedOf = (driverId) =>
  db.prepare("SELECT binId FROM completedStops WHERE driverId = ? AND thisTrip = 1 ORDER BY number").all(driverId).map((row) => row.binId);

// Without the ones whose reading is Suspect: more readings or the handler must confirm it first.
const waitingBins = () =>
  db.prepare(`SELECT * FROM bins WHERE status = 'Collection Required' AND onHold = 0 AND id NOT IN (SELECT binId FROM assignments) AND id NOT IN ${HELD}`).all().map(withOverdue);

// ---- Planning. Every assignment goes through these limits, in the same transaction. ----

const isActive = (bin) => bin.status === "Collection Required"; // the others on a route are being checked

// On duty, but the app has lost its connection. Such a driver gets no new stops.
export const isSilent = ({ isOnline, heartbeatAt, lastSeenAt }) =>
  Boolean(isOnline) && Date.now() - Date.parse(heartbeatAt ?? lastSeenAt) > HEARTBEAT_LATE_SECONDS * 1000;

// What dispatch.js needs to know about a driver.
function planned(driver) {
  const truck = truckOf(driver.id);
  const checked = checkedLoad(driver.id);
  const since = driver.shiftStartedAt ?? new Date().toISOString();
  const { done } = db.prepare("SELECT COUNT(*) AS done FROM completedStops WHERE driverId = ? AND completedAt >= ?").get(driver.id, since);
  return {
    ...driver,
    isSilent: isSilent(driver),
    limitL: limitOf(truck),
    compaction: truck?.compaction ?? 1,
    accepts: truck ? typesOf(truck) : undefined,
    usedL: (truck?.collectedL ?? 0) + checked.litres,
    maxStops: driver.maxStops - done - checked.count,
    minutesLeft: driver.shiftMinutes - (Date.now() - Date.parse(since)) / 60_000,
  };
}

// Distances, times and loads for one plan. The same way is looked up only once.
// predicted: with the level that a dustbin will probably have when the truck arrives. That is for waiting
// dustbins, which another truck can still get later. Everything else uses the level that was measured, so
// "collected + assigned + new" is what the handler sees, and the 10% of MAX_LOAD_SHARE is the reserve.
function planTools({ predicted = false } = {}) {
  const ways = new Map();
  const way = (from, to) => {
    const key = `${from.latitude},${from.longitude}>${to.latitude},${to.longitude}`;
    if (!ways.has(key)) ways.set(key, travel(from, to));
    return ways.get(key);
  };
  const speeds = new Map(); // the same dustbin is looked at many times in one plan
  const speed = (id) => {
    if (!speeds.has(id)) speeds.set(id, predicted ? speedOf(id) ?? 0 : 0);
    return speeds.get(id);
  };
  return {
    end: DEPOT,
    distance: (from, to) => way(from, to).km,
    minutes: (from, to) => way(from, to).minutes,
    loadOf: (bin, minutes) => (bin.sizeL * predictLevel(bin, minutes, speed(bin.id))) / 100,
    stopMinutes: getSetting("stopMinutes"),
    unloadMinutes: UNLOAD_MINUTES,
  };
}

function planWaiting(more) {
  const drivers = db.prepare("SELECT * FROM drivers WHERE isOnline = 1 ORDER BY id").all();
  const current = Object.fromEntries(drivers.map(({ id }) => [id, stopsOf(id).filter(isActive)]));
  const avoid = Object.fromEntries(db.prepare("SELECT binId, driverId FROM releasedStops").all().map((row) => [row.binId, row.driverId]));
  return { drivers, ...assignRoutesToOnlineDrivers(drivers.map(planned), waitingBins(), { ...planTools({ predicted: true }), current, avoid, ...more }) };
}

// Gives every waiting dustbin to a driver who is online and has space and time for it.
// Dustbins that have a driver never move.
export function assignWaitingBins() {
  inTransaction(() => {
    if (waitingBins().length === 0) return;
    const extra = db.prepare(`SELECT * FROM bins WHERE status = 'Pending' AND priority = 'Medium' AND id NOT IN (SELECT binId FROM assignments) AND id NOT IN ${HELD}`).all();
    const { routes } = planWaiting({ extra, topUpKm: getSetting("topUpKm") });
    for (const [driverId, binIds] of Object.entries(routes)) saveRoute(driverId, binIds);
  });
}

// For a dustbin whose type is the problem: which trucks would accept it. An empty list: none in the whole fleet.
function withType(why) {
  if (!["wasteType", "noDriver"].includes(why.reason)) return why;
  const { wasteType } = db.prepare("SELECT wasteType FROM bins WHERE id = ?").get(why.binId);
  const plates = trucksFor(wasteType).map((truck) => truck.plate);
  return why.reason === "wasteType" || plates.length === 0 ? { ...why, reason: "wasteType", wasteType, plates } : why;
}

// Why each waiting dustbin has no driver, and what is planned for after the unloading.
export function explainWaiting() {
  const { reasons, later } = planWaiting();
  const held = db.prepare("SELECT id FROM bins WHERE status = 'Collection Required' AND onHold = 1").all().map(({ id }) => ({ binId: id, reason: "onHold" }));
  const suspect = db.prepare(`SELECT id FROM bins WHERE status = 'Collection Required' AND onHold = 0 AND id IN ${HELD} AND id NOT IN (SELECT binId FROM assignments)`).all();
  const waiting = [...Object.entries(reasons).map(([binId, why]) => ({ binId, ...why })), ...held, ...suspect.map(({ id }) => ({ binId: id, reason: "suspect" }))];
  return { waiting: waiting.map(withType), nextTrips: later };
}

const round = (value) => Math.round(value * 10) / 10;

// For the capacity bar: litres, stops and minutes of a driver's shift.
export function describeLoad(driver) {
  const truck = truckOf(driver.id);
  const plan = planned(driver);
  const trip = measure(stopsOf(driver.id).filter(isActive), { start: { latitude: driver.lat, longitude: driver.lng }, compaction: plan.compaction }, planTools());
  const collectedL = round(truck?.collectedL ?? 0);
  const elapsed = driver.shiftMinutes - plan.minutesLeft;
  return {
    capacityL: truck?.capacityL ?? null, limitL: plan.limitL, collectedL, assignedL: round(plan.usedL - collectedL + trip.litres),
    stopsLeft: Math.max(0, plan.maxStops), minutes: Math.round(elapsed + trip.minutes),
  };
}

const PROBLEMS = {
  nextTrip: ["loadLimit", "This does not fit into the truck."], tooBig: ["loadLimit", "This does not fit into the truck."],
  stopLimit: ["stopLimit", "This driver has the highest number of stops for this shift."],
  shiftLimit: ["shiftLimit", "There is not enough time left in this driver's shift."],
  silent: ["silent", "This driver has not been heard from for some minutes."],
  wasteType: ["wrongType", "This truck does not accept this type of waste."],
  noVolume: ["needsVolume", "Enter the volume of the truck first."],
};
function refuse(reason) {
  const [code, message] = PROBLEMS[reason] ?? ["badPlace", "This stop cannot be planned."];
  throw new AppError(409, message, undefined, code);
}

// After a change of a truck or a dustbin: what the driver already has must still fit.
export function mustStillFit(driverId) {
  const { limitL, collectedL, assignedL } = describeLoad(db.prepare("SELECT * FROM drivers WHERE id = ?").get(driverId));
  if (collectedL + assignedL > 0 && limitL !== null && collectedL + assignedL > limitL) refuse("nextTrip");
}

// The same for the types of waste. Also for stops that are being checked: they may come back to the driver.
export function mustAccept(driverId) {
  const truck = truckOf(driverId);
  if (truck && stopsOf(driverId).some((bin) => !canTake({ accepts: typesOf(truck) }, bin))) {
    throw new AppError(409, "The driver has stops with a type of waste that the truck would not accept.", undefined, "typeInUse");
  }
}

// ---- Shifts ----

// A shift goes on after a short break, and a new one starts after a long one.
export function startShift(driver) {
  const isOver = !driver.shiftStartedAt || (driver.offDutyAt && Date.now() - Date.parse(driver.offDutyAt) > SHIFT_BREAK_HOURS * 3_600_000);
  if (isOver) newShift(driver.id);
}
export const newShift = (driverId) => db.prepare("UPDATE drivers SET shiftStartedAt = ? WHERE id = ?").run(new Date().toISOString(), driverId);

// ---- Saving ----

function saveRoute(driverId, binIds) {
  const oldStops = stopsOf(driverId);
  // A driver who finished everything starts a new trip, so progress starts at 0 again.
  if (oldStops.length === 0 && binIds.length > 0) {
    db.prepare("UPDATE completedStops SET thisTrip = 0 WHERE driverId = ?").run(driverId);
  }
  const had = new Set(oldStops.map((bin) => bin.id));
  binIds.forEach((binId, position) => {
    if (had.has(binId)) {
      db.prepare("UPDATE assignments SET position = ? WHERE binId = ? AND driverId = ?").run(position, binId, driverId);
    } else {
      db.prepare(
        `INSERT INTO assignments (binId, driverId, position, assignedAt, levelAtStart)
         VALUES (?, ?, ?, ?, (SELECT fillPercentage FROM bins WHERE id = ?))`
      ).run(binId, driverId, position, new Date().toISOString(), binId);
      db.prepare("DELETE FROM releasedStops WHERE binId = ?").run(binId);
      db.prepare("UPDATE bins SET status = 'Collection Required' WHERE id = ?").run(binId); // a Medium bin on the way
    }
  });
  tellDriver(driverId, binIds.filter((binId) => !had.has(binId)));
}

export const unlock = (binId) => db.prepare("DELETE FROM assignments WHERE binId = ?").run(binId);

// The handler takes stops from a driver, for example after a truck breakdown. Another driver
// who is online gets them. Otherwise they wait, and never go straight back to the same driver.
export function releaseStops(driverId, binIds) {
  inTransaction(() => {
    for (const binId of binIds) {
      unlock(binId);
      db.prepare("INSERT OR REPLACE INTO releasedStops (binId, driverId) VALUES (?, ?)").run(binId, driverId);
    }
    assignWaitingBins();
  });
}

// A driver who starts again (truck repaired) may get every waiting dustbin.
export const forgetReleased = (driverId) => db.prepare("DELETE FROM releasedStops WHERE driverId = ?").run(driverId);

// The handler gives one dustbin to a chosen driver, whoever had it before.
export function giveStop(bin, driver) {
  inTransaction(() => {
    if (bin.status !== "Collection Required") throw new AppError(409, `Dustbin ${bin.id} does not need collection.`);
    if (ownerOf(bin.id) === driver.id) return;
    if (bin.onHold) throw new AppError(409, "This dustbin is on hold.", undefined, "onHold");
    if (isHeld(bin.id) && !ownerOf(bin.id)) throw new AppError(409, "Decide about the reading of this dustbin first.", undefined, "notSent");
    unlock(bin.id);
    const current = { [driver.id]: stopsOf(driver.id).filter(isActive) };
    const { routes, reasons } = assignRoutesToOnlineDrivers([planned(driver)], [bin], { ...planTools(), current });
    if (reasons[bin.id]) refuse(reasons[bin.id].reason);
    saveRoute(driver.id, routes[driver.id]);
  });
}

// Who of these drivers has space and time for these stops, the fullest first. Changes nothing.
// together: as few drivers as possible. Otherwise they share the stops by distance.
// Returns the new routes, takers: { binId: driverId }, left: { binId: { reason, drivers } } with the exact
// reasons, and loads: { driverId: the load before, with newL and stops for what is added }.
export function planHandTo(drivers, bins, { together = false } = {}) {
  const tools = { ...planTools(), order: fullestFirst };
  const receivers = drivers.map(planned);
  const current = Object.fromEntries(drivers.map(({ id }) => [id, stopsOf(id).filter(isActive)]));
  const { routes } = (together ? assignTogether : assignRoutesToOnlineDrivers)(receivers, bins, { ...tools, current });
  const moving = new Map(bins.map((bin) => [bin.id, bin]));
  const takers = Object.fromEntries(Object.entries(routes).flatMap(([id, binIds]) => binIds.filter((binId) => moving.has(binId)).map((binId) => [binId, id])));

  const mine = (id) => bins.filter((bin) => takers[bin.id] === id);
  const binOf = (binId, id) => moving.get(binId) ?? current[id].find((bin) => bin.id === binId);
  const after = Object.fromEntries(drivers.map(({ id }) => [id, routes[id]?.map((binId) => binOf(binId, id)) ?? current[id]]));
  const left = Object.fromEntries(bins.filter((bin) => !takers[bin.id]).map((bin) => [bin.id, explainLeft(receivers, after, bin, tools)]));
  const loads = Object.fromEntries(drivers.map((driver, index) => {
    const { capacityL, limitL, collectedL, assignedL } = describeLoad(driver);
    const newL = mine(driver.id).reduce((sum, bin) => sum + tools.loadOf(bin, 0) / receivers[index].compaction, 0);
    return [driver.id, { capacityL, limitL, collectedL, assignedL, newL: round(newL), stops: mine(driver.id).length }];
  }));
  return { routes, takers, left, loads };
}

// Does what planHandTo found, in the same transaction.
export function handTo({ routes, takers }) {
  Object.keys(takers).forEach(unlock);
  for (const id of new Set(Object.values(takers))) saveRoute(id, routes[id]);
}

// The dustbin was collected: it leaves the route and counts in the driver's progress.
export function completeStop(bin, driverId, { distanceM = null, needsCheck = false } = {}) {
  unlock(bin.id);
  db.prepare("INSERT INTO completedStops (binId, location, driverId, completedAt, distanceM, needsCheck, lat, lng) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
    .run(bin.id, bin.location, driverId, new Date().toISOString(), distanceM, needsCheck ? 1 : 0, bin.latitude, bin.longitude);
}
