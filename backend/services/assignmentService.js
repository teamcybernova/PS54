// Which driver must collect which dustbin. A dustbin given to a driver is locked to that
// driver until it is collected: it is one row in the "assignments" table, and its ID is
// that table's primary key, so a second driver can never get it as well.
import { db, inTransaction } from "../database/db.js";
import { DEPOT } from "../config.js";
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
    const { routes } = assignRoutesToOnlineDrivers(drivers, waiting, { current, end: DEPOT });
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
    }
  });
}

export const unlock = (binId) => db.prepare("DELETE FROM assignments WHERE binId = ?").run(binId);

// The dustbin was collected: it leaves the route and counts in the driver's progress.
export function completeStop(bin, driverId) {
  unlock(bin.id);
  db.prepare("INSERT INTO completedStops (binId, location, driverId, completedAt) VALUES (?, ?, ?, ?)")
    .run(bin.id, bin.location, driverId, new Date().toISOString());
}
