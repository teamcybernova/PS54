// Trucks, drivers, duty and what a driver does with a stop.
import { db, inTransaction } from "../database/db.js";
import { FAR_FROM_BIN_METRES, GPS_FRESH_MINUTES, UNDO_SECONDS, UNDO_EXTRA_SECONDS } from "../config.js";
import { distanceKm } from "../../frontend/src/services/collectionOrder.js";
import { AppError } from "../middleware/errorHandler.js";
import { nearestArea } from "./dispatch.js";
import { getAllBins, getBin, updateBin } from "./binService.js";
import {
  assignWaitingBins, completedOf, forgetReleased, giveStop, lockAgain, ownerOf, releaseStops, stopsOf,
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
  ).all().map(describe);
  return {
    trucks: db.prepare("SELECT * FROM trucks ORDER BY LENGTH(id), id").all(),
    drivers,
    routes: Object.fromEntries(
      drivers.map(({ id }) => [id, { stops: stopsOf(id).map((bin) => bin.id), done: completedOf(id) }])
    ),
    toCheck: db.prepare(
      `SELECT number, binId, location, drivers.name AS driverName, distanceM, completedAt
       FROM completedStops JOIN drivers ON drivers.id = driverId WHERE needsCheck = 1 ORDER BY number DESC`
    ).all(),
  };
}

// Everything one driver sees: only their own truck and stops.
export function getMyRoute(driverId) {
  const driver = getDriver(driverId);
  const truck = db.prepare("SELECT plate FROM trucks WHERE id = ?").get(driver.assignedTruckId);
  return { driver, plate: truck?.plate ?? null, stops: stopsOf(driverId), done: completedOf(driverId) };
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
  return db.prepare("SELECT * FROM trucks WHERE id = ?").get(id) ?? fail(404, "needsTruck", `Truck ${id} was not found.`);
}

export function addTruck({ plate }) {
  const id = nextId("T", "trucks");
  db.prepare("INSERT INTO trucks (id, plate) VALUES (?, ?)").run(id, checkPlate(plate));
  return getTruck(id);
}

export function editTruck(id, { plate }) {
  getTruck(id);
  db.prepare("UPDATE trucks SET plate = ? WHERE id = ?").run(checkPlate(plate, id), id);
  return getTruck(id);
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
export async function addDriver({ name, placeId, truckId, ...login }) {
  const account = await readAccount(login);
  return inTransaction(() => {
    const cleanName = checkName(name);
    const place = db.prepare("SELECT * FROM bins WHERE id = ?").get(String(placeId ?? ""));
    if (!place) fail(400, "needsPlace", "Choose a starting area.");
    const id = nextId("D", "drivers");
    db.prepare("INSERT INTO drivers (id, name, assignedTruckId, lat, lng, area, lastSeenAt) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run(id, cleanName, checkTruck(truckId || null, id), place.latitude, place.longitude, place.location, now());
    if (account) saveDriverAccount(id, account);
    return getDriver(id);
  });
}

// Send only what should change. truckId null takes the truck away.
export async function editDriver(id, { name, truckId, ...login }) {
  const account = await readAccount(login);
  return inTransaction(() => {
    const driver = getDriver(id);
    if (name !== undefined) db.prepare("UPDATE drivers SET name = ? WHERE id = ?").run(checkName(name), id);
    if (truckId !== undefined && (truckId || null) !== driver.assignedTruckId) {
      const next = checkTruck(truckId || null, id);
      if (next === null && driver.isOnline) fail(409, "onDuty", "Switch the driver to Offline before taking the truck away.");
      db.prepare("UPDATE drivers SET assignedTruckId = ? WHERE id = ?").run(next, id);
    }
    if (account) saveDriverAccount(id, account);
    return getDriver(id);
  });
}

// The login goes too, and the driver's unfinished dustbins are shared out again.
export function deleteDriver(id) {
  return inTransaction(() => {
    const driver = getDriver(id);
    db.prepare("DELETE FROM drivers WHERE id = ?").run(id);
    assignWaitingBins();
    return driver;
  });
}

// ---- Duty, position and collecting ----

// Online: the driver gets waiting dustbins only. Offline: the driver's stops stay locked to them.
export function setDuty(id, isOnline, point) {
  if (typeof isOnline !== "boolean") throw new AppError(400, "isOnline must be true or false.");
  return inTransaction(() => {
    const driver = getDriver(id);
    if (isOnline && !driver.assignedTruckId) fail(409, "needsTruck", "Assign a truck first.");
    db.prepare("UPDATE drivers SET isOnline = ? WHERE id = ?").run(isOnline ? 1 : 0, id);
    if (point) savePosition(id, point);
    if (isOnline && !driver.isOnline) forgetReleased(id);
    assignWaitingBins();
    return { ...getDriver(id), stops: stopsOf(id).length };
  });
}

// Sent by the driver's own device.
export function savePosition(id, point) {
  db.prepare("UPDATE drivers SET lat = ?, lng = ?, area = ?, lastSeenAt = ?, gpsAt = ? WHERE id = ?")
    .run(point.latitude, point.longitude, nearestArea(point, getAllBins()), now(), now(), id);
}

// A driver collects one of their own stops. If GPS shows them far away, they must confirm.
export function collectStop(driverId, binId, { point, confirmed }) {
  const { bin, undo } = inTransaction(() => {
    const old = getBin(binId);
    if (ownerOf(old.id) !== driverId) fail(403, "notYourStop", "This dustbin is not on your route.");
    const driver = getDriver(driverId);
    // A device that sends no position now, but did a moment ago, is measured from there.
    const here = point ?? (driver.gpsLive ? { latitude: driver.lat, longitude: driver.lng } : null);
    const distanceM = here && Math.round(distanceKm(here, old) * 1000);
    const isFar = distanceM > FAR_FROM_BIN_METRES;
    if (isFar && confirmed !== true) {
      const error = new AppError(409, `GPS shows you ${distanceM} m from this dustbin. Confirm to continue.`, undefined, "farAway");
      error.details = { distanceM };
      throw error;
    }

    const stop = db.prepare("SELECT * FROM assignments WHERE binId = ?").get(old.id);
    const bin = updateBin(old.id, { status: "Collected", fillPercentage: 0 }, { distanceM, needsCheck: isFar });
    if (point) {
      savePosition(driverId, point);
    } else if (!driver.gpsLive) {
      // Without GPS, the last collected dustbin is the best guess of where the driver is.
      db.prepare("UPDATE drivers SET lat = ?, lng = ?, area = ?, lastSeenAt = ? WHERE id = ?")
        .run(bin.latitude, bin.longitude, bin.location, now(), driverId);
    }
    return { bin, undo: { stop, fillPercentage: old.fillPercentage, driver, ...latestRows(bin.id) } };
  });
  undos.set(bin.id, { ...undo, until: Date.now() + (UNDO_SECONDS + UNDO_EXTRA_SECONDS) * 1000 });
  return { ...bin, undoSeconds: UNDO_SECONDS };
}

// What is needed to undo the latest collection of each dustbin. It is only kept in memory:
// after a restart of the backend it is simply too late to undo.
const undos = new Map();

// The newest history rows of a dustbin. If they changed, something else happened to it since.
const latestRows = (binId) => ({
  completed: db.prepare("SELECT MAX(number) AS number FROM completedStops WHERE binId = ?").get(binId).number,
  collection: db.prepare("SELECT MAX(number) AS number FROM collections WHERE binId = ?").get(binId).number,
});

// Puts everything back as if the driver never pressed "Mark as collected": the waste, the lock,
// the progress and the history. Refused if the dustbin has changed hands or was collected again.
export function undoCollect(driverId, binId) {
  for (const [id, { until }] of undos) if (until < Date.now()) undos.delete(id);
  const id = binId.toUpperCase();
  const undo = undos.get(id);
  if (undo?.stop.driverId !== driverId) fail(409, "undoTooLate", "It is too late to undo this.");

  const bin = inTransaction(() => {
    const current = getBin(id);
    const { completed, collection } = latestRows(id);
    const changed = completed !== undo.completed || collection !== undo.collection
      || ownerOf(id) !== null || current.status === "Collection Required";
    if (changed) fail(409, "undoTooLate", "It is too late to undo this.");

    db.prepare("DELETE FROM completedStops WHERE number = ?").run(completed);
    db.prepare("DELETE FROM collections WHERE number = ?").run(collection);
    // The lock comes first, so nobody else can be given the dustbin in between.
    lockAgain(undo.stop);
    // Without GPS, collecting moved the driver to this dustbin. Move them back.
    const { lat, lng, area, lastSeenAt, gpsAt } = undo.driver;
    db.prepare("UPDATE drivers SET lat = ?, lng = ?, area = ?, lastSeenAt = ? WHERE id = ? AND gpsAt IS ?")
      .run(lat, lng, area, lastSeenAt, driverId, gpsAt);
    // Waste that the sensor added in these seconds is kept.
    const fillPercentage = Math.min(100, undo.fillPercentage + current.fillPercentage);
    return updateBin(id, { status: "Collection Required", fillPercentage });
  });
  undos.delete(id);
  return bin;
}

// ---- The handler moves stops ----

export function releaseStop(binId) {
  const bin = getBin(binId);
  const driverId = ownerOf(bin.id) ?? fail(409, undefined, `No driver has dustbin ${bin.id}.`);
  releaseStops(driverId, [bin.id]);
}

export function releaseAllStops(driverId) {
  releaseStops(getDriver(driverId).id, stopsOf(driverId).map((bin) => bin.id));
}

export function moveStop(binId, driverId) {
  const bin = getBin(binId);
  const driver = getDriver(String(driverId ?? ""));
  if (!driver.isOnline) fail(409, undefined, "Choose a driver who is on duty.");
  giveStop(bin, driver);
}

// The handler looked at a collection that was confirmed from far away.
export function markChecked(number) {
  const { changes } = db.prepare("UPDATE completedStops SET needsCheck = 0 WHERE number = ?").run(Number(number) || 0);
  if (changes === 0) fail(404, undefined, "This collection was not found.");
}
