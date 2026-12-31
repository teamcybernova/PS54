// What is in each truck, and what each driver may still take.
import { db } from "../database/db.js";
import { MAX_LOAD_SHARE, NOISE_POINTS } from "../config.js";

const now = () => new Date().toISOString();
const round = (litres) => Math.round(litres * 10) / 10;
export const truckOf = (driverId) =>
  db.prepare("SELECT trucks.* FROM trucks JOIN drivers ON assignedTruckId = trucks.id WHERE drivers.id = ?").get(driverId) ?? null;

export const limitOf = (truck) => (truck?.capacityL ? round(truck.capacityL * MAX_LOAD_SHARE) : null);

// Waste of stops that are being checked. It is in the truck or still in the dustbin, but not counted yet.
export function checkedLoad(driverId) {
  const rows = db.prepare(
    `SELECT sizeL, fillPercentage, (SELECT MAX(baseline) FROM verifications v WHERE v.binId = bins.id AND v.state IN ('waiting', 'review')) AS baseline
     FROM assignments JOIN bins ON bins.id = binId WHERE driverId = ? AND status <> 'Collection Required'`
  ).all(driverId);
  const litres = rows.reduce((sum, { sizeL, fillPercentage, baseline }) => sum + (sizeL * (baseline ?? fillPercentage)) / 100, 0);
  return { count: rows.length, litres: litres / (truckOf(driverId)?.compaction ?? 1) };
}

export function addToTruck(truckId, litres) {
  if (truckId && litres > 0) db.prepare("UPDATE trucks SET collectedL = ROUND(collectedL + ?, 1) WHERE id = ?").run(litres, truckId);
}

// Adds what a checked stop put into the truck: only the difference between before and after.
// level: after the pickup, or null if nobody knows; then the dustbin counts as emptied completely.
export function addRemoved(check, level) {
  const points = Math.max(0, check.baseline - (level ?? 0));
  const truck = check.truckId && db.prepare("SELECT * FROM trucks WHERE id = ?").get(check.truckId);
  if (!truck || points < NOISE_POINTS) return;
  const { sizeL } = db.prepare("SELECT sizeL FROM bins WHERE id = ?").get(check.binId);
  const removed = (sizeL * points) / 100 / truck.compaction;
  // The same stop may be tried twice, and both times count from the same level.
  const { counted } = db.prepare(
    `SELECT TOTAL(v.removedL) AS counted FROM verifications v JOIN assignments a ON a.binId = v.binId AND a.driverId = v.driverId
     WHERE v.binId = ? AND v.driverId = ? AND v.startedAt >= a.assignedAt`
  ).get(check.binId, check.driverId);
  const added = removed - counted;
  if (added <= 0) return;
  db.prepare("UPDATE verifications SET removedL = removedL + ? WHERE number = ?").run(added, check.number);
  // Collected before the truck was emptied: that waste is already at the depot.
  if (!truck.unloadedAt || check.startedAt > truck.unloadedAt) addToTruck(truck.id, added);
}

export const emptyTruck = (truckId) =>
  db.prepare("UPDATE trucks SET collectedL = 0, unloadedAt = ?, unloadAskedAt = NULL WHERE id = ?").run(now(), truckId);

export const askUnload = (truckId) => db.prepare("UPDATE trucks SET unloadAskedAt = COALESCE(unloadAskedAt, ?) WHERE id = ?").run(now(), truckId);
