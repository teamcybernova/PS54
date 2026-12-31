// Which driver must collect which dustbin. A dustbin given to a driver is locked to that
// driver until it is collected: it is one row in the "assignments" table, and its ID is
// that table's primary key, so a second driver can never get it as well.
import { db, inTransaction } from "../database/db.js";
import { DEPOT } from "../config.js";
import { AppError } from "../middleware/errorHandler.js";
import { assignRoutesToOnlineDrivers } from "./dispatch.js";

export const ownerOf = (binId) =>
  db.prepare("SELECT driverId FROM assignments WHERE binId = ?").get(binId)?.driverId ?? null;

// A driver's dustbins, in visit order.
export const stopsOf = (driverId) =>
  db.prepare("SELECT bins.* FROM assignments JOIN bins ON bins.id = binId WHERE driverId = ? ORDER BY position").all(driverId);

export const completedOf = (driverId) =>
  db.prepare("SELECT binId FROM completedStops WHERE driverId = ? AND thisTrip = 1 ORDER BY number").all(driverId).map((row) => row.binId);

const waitingBins = () =>
  db.prepare("SELECT * FROM bins WHERE status = 'Collection Required' AND id NOT IN (SELECT binId FROM assignments)").all();

// Gives every waiting dustbin to a driver who is online. Dustbins that have a driver never move.
export function assignWaitingBins() {
  inTransaction(() => {
    const drivers = db.prepare("SELECT id, isOnline, lat, lng FROM drivers WHERE isOnline = 1 ORDER BY id").all();
    const waiting = waitingBins();
    if (drivers.length === 0 || waiting.length === 0) return;
    const current = Object.fromEntries(drivers.map(({ id }) => [id, stopsOf(id)]));
    const avoid = Object.fromEntries(db.prepare("SELECT binId, driverId FROM releasedStops").all().map((row) => [row.binId, row.driverId]));
    const { routes } = assignRoutesToOnlineDrivers(drivers, waiting, { current, end: DEPOT, avoid });
    for (const [driverId, binIds] of Object.entries(routes)) saveRoute(driverId, current[driverId], binIds);
  });
}

function saveRoute(driverId, oldStops, binIds) {
  // A driver who finished everything starts a new trip, so progress starts at 0 again.
  if (oldStops.length === 0 && binIds.length > 0) {
    db.prepare("UPDATE completedStops SET thisTrip = 0 WHERE driverId = ?").run(driverId);
  }
  const had = new Set(oldStops.map((bin) => bin.id));
  binIds.forEach((binId, position) => {
    if (had.has(binId)) {
      db.prepare("UPDATE assignments SET position = ? WHERE binId = ? AND driverId = ?").run(position, binId, driverId);
    } else {
      db.prepare("INSERT INTO assignments (binId, driverId, position, assignedAt) VALUES (?, ?, ?, ?)")
        .run(binId, driverId, position, new Date().toISOString());
      db.prepare("DELETE FROM releasedStops WHERE binId = ?").run(binId);
    }
  });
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
    unlock(bin.id);
    const stops = stopsOf(driver.id);
    const { routes } = assignRoutesToOnlineDrivers([driver], [bin], { current: { [driver.id]: stops }, end: DEPOT });
    saveRoute(driver.id, stops, routes[driver.id]);
  });
}

// Undo of a collection: the driver gets the dustbin back at the same place in the route.
export function lockAgain({ binId, driverId, position, assignedAt }) {
  // New stops may have taken that place since.
  if (db.prepare("SELECT 1 FROM assignments WHERE driverId = ? AND position = ?").get(driverId, position)) {
    db.prepare("UPDATE assignments SET position = position + 1 WHERE driverId = ? AND position >= ?").run(driverId, position);
  }
  db.prepare("INSERT INTO assignments (binId, driverId, position, assignedAt) VALUES (?, ?, ?, ?)")
    .run(binId, driverId, position, assignedAt);
}

// The dustbin was collected: it leaves the route and counts in the driver's progress.
export function completeStop(bin, driverId, { distanceM = null, needsCheck = false } = {}) {
  unlock(bin.id);
  db.prepare("INSERT INTO completedStops (binId, location, driverId, completedAt, distanceM, needsCheck) VALUES (?, ?, ?, ?, ?, ?)")
    .run(bin.id, bin.location, driverId, new Date().toISOString(), distanceM, needsCheck ? 1 : 0);
}
