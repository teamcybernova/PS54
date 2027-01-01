// Trucks, drivers, duty and what a driver does with a stop.
import { db, inTransaction } from "../database/db.js";
import { GPS_FRESH_MINUTES, UNDO_SECONDS, UNDO_EXTRA_SECONDS, WASTE_TYPES } from "../config.js";
import { distanceKm } from "../../frontend/src/services/collectionOrder.js";
import { AppError } from "../middleware/errorHandler.js";
import { logDecision } from "./decisionLog.js";
import { nearestArea } from "./dispatch.js";
import { addAlert } from "./alertService.js";
import { checklistOf, isStopped } from "./checklistService.js";
import { noticeAway, restartCountdown } from "./awayService.js";
import { forgetLostStops, messagesOf } from "./messageService.js";
import { problemsOf } from "./problemService.js";
import { getAllBins, getBin } from "./binService.js";
import { cancelCheck, checksOf, openCheck, startCheck } from "./verificationService.js";
import { getSetting } from "./settingsService.js";
import { saveUnload, siteAt } from "./unloadService.js";
import { askUnload, emptyTruck, truckOf, typesOf } from "./loadService.js";
import {
  assignWaitingBins, completedOf, describeLoad, explainWaiting, forgetReleased, giveStop, mustAccept, mustStillFit, newShift, ownerOf,
  releaseStops, isSilent, startShift, stopsOf,
} from "./assignmentService.js";
import { checkNewPassword, checkUsername, hashPassword, saveDriverAccount } from "./authService.js";

const fail = (statusCode, code, message) => { throw new AppError(statusCode, message, undefined, code); };
const now = () => new Date().toISOString();

// T1, T2 ... the next free number.
const nextId = (letter, table) =>
  letter + (Math.max(0, ...db.prepare(`SELECT id FROM ${table}`).all().map((row) => Number(row.id.slice(1)) || 0)) + 1);

// ---- Reading ----

export function getDriver(id) {
  const driver = db.prepare("SELECT * FROM drivers WHERE id = ?").get(id);
  if (!driver) fail(404, "needsDriver", `Driver ${id} was not found.`);
  return describe(driver);
}

const describe = (driver) => ({
  ...driver,
  isOnline: driver.isOnline === 1,
  gpsLive: driver.gpsAt !== null && Date.now() - Date.parse(driver.gpsAt) < GPS_FRESH_MINUTES * 60_000,
});

// Everything the handler sees about the fleet.
export function getFleet() {
  const drivers = db.prepare(
    `SELECT drivers.*, users.username FROM drivers LEFT JOIN users ON users.driverId = drivers.id
     ORDER BY LENGTH(drivers.id), drivers.id`
  ).all().map((driver) => ({ ...describe(driver), load: describeLoad(driver), isSilent: isSilent(driver) }));
  return {
    trucks: db.prepare("SELECT * FROM trucks ORDER BY LENGTH(id), id").all().map((truck) => ({ ...truck, accepts: typesOf(truck) })),
    drivers,
    ...explainWaiting(),
    routes: Object.fromEntries(
      drivers.map(({ id }) => [id, { stops: stopsOf(id).map((bin) => bin.id), done: completedOf(id) }])
    ),
    toCheck: db.prepare(
      `SELECT number, binId, location, drivers.name AS driverName, distanceM, completedAt
       FROM completedStops JOIN drivers ON drivers.id = driverId WHERE needsCheck = 1 ORDER BY number DESC`
    ).all(),
  };
}

const NEARLY_FULL = 0.75;

// Everything one driver sees: only their own truck and stops.
export function getMyRoute(driverId) {
  const driver = getDriver(driverId);
  const truck = truckOf(driverId);
  const stops = stopsOf(driverId);
  const load = describeLoad(driver);
  // Only planned: another driver may still get these stops.
  const laterTrips = (explainWaiting().nextTrips[driverId] ?? []).map((trip) =>
    trip.map((id) => db.prepare("SELECT id, location, latitude, longitude FROM bins WHERE id = ?").get(id)));
  const nextTrip = laterTrips[0] ?? [];
  const hasWork = stops.some((bin) => bin.status === "Collection Required");
  return {
    driver, plate: truck?.plate ?? null, stops, load, nextTrip: nextTrip.length, laterTrips, unloadAskedAt: truck?.unloadAskedAt ?? null,
    // Nothing more fits, or nothing is left to do before the depot.
    mustUnload: !hasWork && load.collectedL > 0 && (nextTrip.length > 0 || load.collectedL >= load.limitL * NEARLY_FULL),
    done: completedOf(driverId), ...checksOf(driverId), problems: problemsOf(driverId), checklist: checklistOf(driverId), messages: messagesOf(driverId),
  };
}

// ---- Trucks ----

function checkPlate(text, ownId) {
  const plate = typeof text === "string" ? text.trim().toUpperCase() : "";
  if (!plate || plate.length > 20) fail(400, "needsPlate", "Enter a number plate (20 characters at most).");
  const plain = (value) => value.replace(/[^\p{L}\p{N}]/gu, "");
  const used = db.prepare("SELECT * FROM trucks").all().some((truck) => truck.id !== ownId && plain(truck.plate) === plain(plate));
  if (used) fail(409, "plateUsed", "This truck is already registered.");
  return plate;
}

function getTruck(id) {
  const truck = db.prepare("SELECT * FROM trucks WHERE id = ?").get(id) ?? fail(404, "needsTruck", `Truck ${id} was not found.`);
  return { ...truck, accepts: typesOf(truck) };
}

export const TRUCK_TYPES = ["auto", "mini", "tipper", "compactor", "other"];

function checkVolume({ type, capacityL, compaction }) {
  const isBetween = (value, min, max) => typeof value === "number" && value >= min && value <= max;
  if (!isBetween(capacityL, 10, 100_000)) fail(400, "needsVolume", "Enter the volume of the truck in litres (10 to 100000).");
  if (!isBetween(compaction, 1, 10)) fail(400, "badCompaction", "The compaction must be a number from 1 to 10.");
  return [TRUCK_TYPES.includes(type) ? type : "other", capacityL, compaction];
}

export function addTruck({ plate, compaction = 1, accepts = ["wet", "dry"], ...rest }) {
  const id = nextId("T", "trucks");
  const cleanPlate = checkPlate(plate);
  db.prepare("INSERT INTO trucks (id, plate, type, capacityL, compaction, accepts) VALUES (?, ?, ?, ?, ?, ?)").run(id, cleanPlate, ...checkVolume({ ...rest, compaction }), checkAccepts(accepts));
  return getTruck(id);
}

// Send only what should change. If the truck gets less space, everything planned for it must still fit.
export function editTruck(id, changes) {
  return inTransaction(() => {
    const old = getTruck(id);
    const truck = { ...old, ...changes };
    db.prepare("UPDATE trucks SET plate = ?, type = ?, capacityL = ?, compaction = ?, accepts = ? WHERE id = ?").run(checkPlate(truck.plate, id), ...checkVolume(truck), checkAccepts(truck.accepts), id);
    const holder = db.prepare("SELECT id FROM drivers WHERE assignedTruckId = ?").get(id);
    if (holder && (truck.capacityL < old.capacityL || truck.compaction < old.compaction)) mustStillFit(holder.id);
    if (holder) mustAccept(holder.id);
    assignWaitingBins(); // there may be more space now
    return getTruck(id);
  });
}

function logUnloaded(truck, driverId, actor, site) {
  const at = new Date().toISOString();
  const litres = emptyTruck(truck, actor !== "gps");
  saveUnload(truck, driverId, { at, litres, site, confirmedBy: actor });
  logDecision({ driverId, result: "unloaded", actor, details: { plate: truck.plate, litres } });
  assignWaitingBins(); // the next trip
}

// The driver says that the truck was emptied at the depot. GPS proves it, or the handler confirms.
export function unload(driverId, point) {
  return inTransaction(() => {
    const truck = truckOf(driverId) ?? fail(409, "needsTruck", "Assign a truck first.");
    if (point) savePosition(driverId, point);
    const driver = getDriver(driverId);
    const site = driver.gpsLive ? siteAt({ latitude: driver.lat, longitude: driver.lng }, getSetting("gpsMetres")) : undefined;
    if (site) logUnloaded(truck, driverId, "gps", site);
    else if (!truck.unloadAskedAt) {
      askUnload(truck.id);
      const { unloadAskedAt: at, unloadAskedL: litres } = truckOf(driverId);
      saveUnload(truck, driverId, { at, litres });
    }
    return { unloaded: Boolean(site) };
  });
}

export function confirmUnloaded(truckId, actor) {
  inTransaction(() => {
    const truck = getTruck(truckId);
    logUnloaded(truck, db.prepare("SELECT id FROM drivers WHERE assignedTruckId = ?").get(truckId)?.id, actor);
  });
}

export function deleteTruck(id) {
  const truck = getTruck(id);
  const holder = db.prepare("SELECT isOnline FROM drivers WHERE assignedTruckId = ?").get(id);
  if (holder?.isOnline) fail(409, "onDuty", "Switch the driver to Offline before taking the truck away.");
  db.prepare("DELETE FROM trucks WHERE id = ?").run(id);
  return truck;
}

// ---- Drivers and their logins ----

function checkName(text) {
  const name = typeof text === "string" ? text.trim() : "";
  if (!name || name.length > 40) fail(400, "needsName", "Enter the driver's name (40 characters at most).");
  return name;
}

// Returns the types as the database keeps them, always in the same order.
function checkAccepts(accepts) {
  if (!Array.isArray(accepts) || accepts.length === 0 || accepts.some((type) => !WASTE_TYPES.includes(type))) fail(400, "needsAccepts", `accepts must be a list with one or more of: ${WASTE_TYPES.join(", ")}.`);
  return WASTE_TYPES.filter((type) => accepts.includes(type)).join(",");
}
function checkTruck(truckId, driverId) {
  if (truckId === null) return null;
  getTruck(truckId);
  const holder = db.prepare("SELECT id FROM drivers WHERE assignedTruckId = ?").get(truckId);
  if (holder && holder.id !== driverId) fail(409, "truckUsed", "Another driver already has this truck.");
  return truckId;
}

// Checks the login fields and hashes the password. Empty means: not filled in.
async function readAccount({ username, password }) {
  const account = {};
  if (username) account.username = checkUsername(username);
  if (password) account.passwordHash = await hashPassword(checkNewPassword(password));
  return account.username || account.passwordHash ? account : null;
}

// placeId is the dustbin where the driver starts. A login is optional and can be added later.
export async function addDriver({ name, placeId, truckId, phone = "", ...login }) {
  const account = await readAccount(login);
  return inTransaction(() => {
    const cleanName = checkName(name);
    const place = db.prepare("SELECT * FROM bins WHERE id = ?").get(String(placeId ?? ""));
    if (!place) fail(400, "needsPlace", "Choose a starting area.");
    const id = nextId("D", "drivers");
    db.prepare("INSERT INTO drivers (id, name, assignedTruckId, lat, lng, area, lastSeenAt, phone) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .run(id, cleanName, checkTruck(truckId || null, id), place.latitude, place.longitude, place.location, now(), checkPhone(phone));
    if (account) saveDriverAccount(id, account);
    return getDriver(id);
  });
}

// Send only what should change. truckId null takes the truck away.
export async function editDriver(id, { name, truckId, maxStops, shiftMinutes, phone, ...login }) {
  const account = await readAccount(login);
  return inTransaction(() => {
    const driver = getDriver(id);
    if (name !== undefined) db.prepare("UPDATE drivers SET name = ? WHERE id = ?").run(checkName(name), id);
    if (truckId !== undefined && (truckId || null) !== driver.assignedTruckId) {
      const next = checkTruck(truckId || null, id);
      if (next && driver.isOnline && isStopped(next)) fail(409, "checklistBlocks", "The shift checklist of this truck is not approved.");
      if (next === null && driver.isOnline) fail(409, "onDuty", "Switch the driver to Offline before taking the truck away.");
      db.prepare("UPDATE drivers SET assignedTruckId = ? WHERE id = ?").run(next, id);
      if (driver.isOnline) needsVolume(id);
      if (next) { mustStillFit(id); mustAccept(id); }
    }
    if (phone !== undefined) db.prepare("UPDATE drivers SET phone = ? WHERE id = ?").run(checkPhone(phone), id);
    if (maxStops !== undefined) db.prepare("UPDATE drivers SET maxStops = ? WHERE id = ?").run(checkWhole(maxStops, 1, 200), id);
    if (shiftMinutes !== undefined) db.prepare("UPDATE drivers SET shiftMinutes = ? WHERE id = ?").run(checkWhole(shiftMinutes, 30, 960), id);
    if (account) saveDriverAccount(id, account);
    assignWaitingBins(); // there may be more space or time now
    return getDriver(id);
  });
}

// With the country code. Empty: this driver gets no SMS.
function checkPhone(text) {
  const phone = typeof text === "string" ? text.replace(/[\s-]/g, "") : null;
  if (phone === "") return null;
  if (phone === null || !/^\+[1-9]\d{7,14}$/.test(phone)) fail(400, "badPhone", "Enter the phone number with the country code, for example +919800000000.");
  return phone;
}

function checkWhole(value, min, max) {
  if (!Number.isInteger(value) || value < min || value > max) fail(400, "badSetting", `Enter a whole number from ${min} to ${max}.`);
  return value;
}

const needsVolume = (driverId) => truckOf(driverId)?.capacityL || fail(409, "needsVolume", "Enter the volume of the truck first.");

// For a driver whose shift is over but who goes on, for example after a change of the plan.
export function startNewShift(driverId) {
  inTransaction(() => {
    newShift(getDriver(driverId).id);
    assignWaitingBins();
  });
}

// The login goes too, and the driver's unfinished dustbins are shared out again.
export function deleteDriver(id) {
  return inTransaction(() => {
    const driver = getDriver(id);
    if (stopsOf(id).some((bin) => openCheck(bin.id))) fail(409, "driverChecked", "Stops of this driver are being checked. Decide about them first.");
    db.prepare("DELETE FROM drivers WHERE id = ?").run(id);
    assignWaitingBins();
    return driver;
  });
}

// ---- Duty, position and collecting ----

// Online: the driver gets waiting dustbins only, never those of another driver. Offline: the driver's
// stops stay locked to them, and the handler gets an alert.
export function setDuty(id, isOnline, point) {
  if (typeof isOnline !== "boolean") throw new AppError(400, "isOnline must be true or false.");
  return inTransaction(() => {
    const driver = getDriver(id);
    if (isOnline && !driver.assignedTruckId) fail(409, "needsTruck", "Assign a truck first.");
    if (isOnline) needsVolume(id);
    db.prepare("UPDATE drivers SET isOnline = ? WHERE id = ?").run(isOnline ? 1 : 0, id);
    if (isOnline && !driver.isOnline) {
      db.prepare("UPDATE drivers SET heartbeatAt = ? WHERE id = ?").run(now(), id);
      startShift(driver);
    }
    if (isOnline && !driver.isOnline) db.prepare("INSERT INTO dutyPeriods (driverId, startedAt) VALUES (?, ?)").run(id, now());
    if (!isOnline && driver.isOnline) {
      db.prepare("UPDATE drivers SET offDutyAt = ? WHERE id = ?").run(now(), id);
      db.prepare("UPDATE dutyPeriods SET endedAt = ? WHERE driverId = ? AND endedAt IS NULL").run(now(), id);
    }
    if (point) savePosition(id, point);
    if (isOnline && !driver.isOnline) {
      forgetReleased(id);
      forgetLostStops(id);
    }
    assignWaitingBins();
    noticeAway();
    return { ...getDriver(id), stops: stopsOf(id).length };
  });
}

// Sent by the driver's own device.
export function savePosition(id, point) {
  db.prepare("UPDATE drivers SET lat = ?, lng = ?, area = ?, lastSeenAt = ?, gpsAt = ? WHERE id = ?")
    .run(point.latitude, point.longitude, nearestArea(point, getAllBins()), now(), now(), id);
}

const wasOnDuty = (driverId, at) =>
  Boolean(db.prepare("SELECT 1 FROM dutyPeriods WHERE driverId = ? AND startedAt <= ? AND (endedAt IS NULL OR endedAt >= ?)").get(driverId, at, at));

// Only a driver on duty can collect. What counts is when the button was pressed, not when it arrived.
function mustBeOnDuty(driverId, binId, { actionAt, isLate }) {
  if (wasOnDuty(driverId, actionAt) || (!isLate && getDriver(driverId).isOnline)) return;
  // The dustbin may be empty although this pickup does not count. since: the phone may send it again.
  if (isLate) addAlert("offDutyCollect", { binId: getBin(binId).id, driverId, since: actionAt });
  fail(409, "offDuty", "You are off duty. Go on duty to mark stops as collected.");
}

// A driver says that one of their own stops is collected. It is then checked (verificationService.js).
// If GPS shows them far away, they must confirm, and the handler decides.
// A late action was pressed without a connection. Its position is from that moment, not from now.
export function collectStop(driverId, binId, { point, confirmed, actionAt, isLate }) {
  mustBeOnDuty(driverId, binId, { actionAt, isLate });
  if (isLate && tellTooLate("lateCollect", driverId, binId, actionAt)) return { tooLate: true };
  const { bin, undo } = inTransaction(() => {
    const old = getBin(binId);
    if (ownerOf(old.id) !== driverId) fail(403, "notYourStop", "This dustbin is not on your route.");
    if (openCheck(old.id)) fail(409, "beingChecked", "This stop is already being checked.");
    const driver = getDriver(driverId);
    // A device that sends no position now, but did a moment ago, is measured from there.
    const here = point ?? (driver.gpsLive && !isLate ? { latitude: driver.lat, longitude: driver.lng } : null);
    const distanceM = here && Math.round(distanceKm(here, old) * 1000);
    const isFar = distanceM > getSetting("gpsMetres");
    if (isFar && confirmed !== true) {
      const error = new AppError(409, `GPS shows you ${distanceM} m from this dustbin. Confirm to continue.`, undefined, "farAway");
      error.details = { distanceM };
      throw error;
    }

    const number = startCheck(old, driverId, { distanceM, problem: here === null ? "noGps" : isFar ? "farAway" : null, actionAt });
    db.prepare("UPDATE problems SET decision = 'collected', decidedAt = ? WHERE binId = ? AND driverId = ? AND decision IS NULL").run(now(), old.id, driverId);
    if (isLate) {
      // nothing is known about where the driver is now
    } else if (point) {
      savePosition(driverId, point);
    } else if (!driver.gpsLive) {
      // Without GPS, the last collected dustbin is the best guess of where the driver is.
      db.prepare("UPDATE drivers SET lat = ?, lng = ?, area = ?, lastSeenAt = ? WHERE id = ?")
        .run(old.latitude, old.longitude, old.location, now(), driverId);
    }
    return { bin: getBin(old.id), undo: { number, driver } };
  });
  undos.set(bin.id, { ...undo, until: Date.now() + (UNDO_SECONDS + UNDO_EXTRA_SECONDS) * 1000 });
  return { ...bin, undoSeconds: UNDO_SECONDS };
}

// Somebody else got the stop, or it was already decided, before this action arrived.
// Also when the driver has the same dustbin again since then: that is another pickup.
export function tellTooLate(kind, driverId, binId, actionAt) {
  const bin = getBin(binId);
  const check = openCheck(bin.id);
  const stop = db.prepare("SELECT assignedAt FROM assignments WHERE binId = ? AND driverId = ?").get(bin.id, driverId);
  if (stop && !check && actionAt >= stop.assignedAt) return false;
  if (check?.driverId !== driverId) addAlert(kind, { binId: bin.id, driverId }); // otherwise it was simply pressed twice
  return true;
}

// What is needed to undo the latest "Mark as collected" of each dustbin. It is only kept in memory:
// after a restart of the backend it is simply too late to undo.
const undos = new Map();

// The driver pressed the button by mistake. Refused once the sensor or the handler has decided.
export function undoCollect(driverId, binId) {
  for (const [id, { until }] of undos) if (until < Date.now()) undos.delete(id);
  const id = binId.toUpperCase();
  const undo = undos.get(id);
  return inTransaction(() => {
    if (undo?.driver.id !== driverId || !cancelCheck(undo.number, driverId, undo.driver.name)) fail(409, "undoTooLate", "It is too late to undo this.");
    // Without GPS, collecting moved the driver to this dustbin. Move them back.
    const { lat, lng, area, lastSeenAt, gpsAt } = undo.driver;
    db.prepare("UPDATE drivers SET lat = ?, lng = ?, area = ?, lastSeenAt = ? WHERE id = ? AND gpsAt IS ?")
      .run(lat, lng, area, lastSeenAt, driverId, gpsAt);
    undos.delete(id);
    return getBin(id);
  });
}

// ---- The handler moves stops ----

// A stop that is being checked stays: the handler can only approve or reject it.
export function releaseStop(binId) {
  const bin = getBin(binId);
  const driverId = ownerOf(bin.id) ?? fail(409, undefined, `No driver has dustbin ${bin.id}.`);
  if (openCheck(bin.id)) fail(409, "beingChecked", "This stop is already being checked.");
  releaseStops(driverId, [bin.id]);
  restartCountdown(driverId);
}

// Stops that are being checked stay: the driver has probably emptied them already.
export function releaseAllStops(driverId) {
  releaseStops(getDriver(driverId).id, stopsOf(driverId).filter((bin) => bin.status === "Collection Required").map((bin) => bin.id));
}

export function moveStop(binId, driverId) {
  const bin = getBin(binId);
  const driver = getDriver(String(driverId ?? ""));
  if (!driver.isOnline) fail(409, undefined, "Choose a driver who is on duty.");
  const from = ownerOf(bin.id);
  giveStop(bin, driver);
  if (from !== null && from !== driver.id) restartCountdown(from);
}

// The handler looked at a collection that was confirmed from far away.
export function markChecked(number) {
  const { changes } = db.prepare("UPDATE completedStops SET needsCheck = 0 WHERE number = ?").run(Number(number) || 0);
  if (changes === 0) fail(404, undefined, "This collection was not found.");
}
