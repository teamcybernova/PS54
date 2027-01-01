// What is in each truck, and what each driver may still take.
import { db } from "../database/db.js";
import { MAX_LOAD_SHARE, NOISE_POINTS } from "../config.js";
import { addToUnload } from "./unloadService.js";

const now = () => new Date().toISOString();
const round = (litres) => Math.round(litres * 10) / 10;
export const truckOf = (driverId) =>
  db.prepare("SELECT trucks.* FROM trucks JOIN drivers ON assignedTruckId = trucks.id WHERE drivers.id = ?").get(driverId) ?? null;

export const limitOf = (truck) => (truck?.capacityL ? round(truck.capacityL * MAX_LOAD_SHARE) : null);

// The types of waste that a truck may take.
export const typesOf = (truck) => truck.accepts.split(",");
// The trucks of the whole fleet that accept this type.
export const trucksFor = (wasteType) => db.prepare("SELECT * FROM trucks ORDER BY LENGTH(id), id").all().filter((truck) => typesOf(truck).includes(wasteType));

// Waste of stops that are being checked. It is in the truck or still in the dustbin, but not counted yet.
export function checkedLoad(driverId) {
  const rows = db.prepare(
    `SELECT sizeL, fillPercentage, (SELECT MAX(baseline) FROM verifications v WHERE v.binId = bins.id AND v.state IN ('waiting', 'review')) AS baseline
     FROM assignments JOIN bins ON bins.id = binId WHERE driverId = ? AND status <> 'Collection Required'`
  ).all(driverId);
  const litres = rows.reduce((sum, { sizeL, fillPercentage, baseline }) => sum + (sizeL * (baseline ?? fillPercentage)) / 100, 0);
  return { count: rows.length, litres: litres / (truckOf(driverId)?.compaction ?? 1) };
}

// The level from which this try removed waste. After a rejected try only what was left then, and what
// was thrown in since, can still be removed.
function levelBefore({ binId, driverId, baseline, startedAt }) {
  const last = db.prepare(
    `SELECT v.level, v.endedAt FROM verifications v JOIN assignments a ON a.binId = v.binId AND a.driverId = v.driverId
     WHERE v.binId = ? AND v.driverId = ? AND v.startedAt >= a.assignedAt AND v.state = 'rejected' ORDER BY v.number DESC LIMIT 1`
  ).get(binId, driverId);
  if (!last) return baseline;
  const { top } = db.prepare("SELECT MAX(level) AS top FROM readings WHERE binId = ? AND accepted = 1 AND at > ? AND at <= ?").get(binId, last.endedAt, startedAt);
  return Math.max(last.level, top ?? 0);
}

// Adds what a collected stop put into the truck: only the difference between before and after.
// level: after the pickup, or null if nobody knows; then the dustbin counts as emptied completely.
export function addRemoved(check, level) {
  const points = Math.max(0, levelBefore(check) - (level ?? 0));
  const truck = check.truckId && db.prepare("SELECT * FROM trucks WHERE id = ?").get(check.truckId);
  if (!truck || points < NOISE_POINTS) return;
  const { sizeL } = db.prepare("SELECT sizeL FROM bins WHERE id = ?").get(check.binId);
  // A partly collected stop was already counted before the handler decided.
  const added = (sizeL * points) / 100 / truck.compaction - check.removedL;
  if (added <= 0) return;
  db.prepare("UPDATE verifications SET removedL = removedL + ? WHERE number = ?").run(added, check.number);
  addToUnload(truck.id, check, added);
  // Collected before the truck was emptied: that waste is already at the depot.
  if (truck.unloadedAt && check.startedAt <= truck.unloadedAt) return;
  const isBeforeAsked = truck.unloadAskedAt && check.startedAt <= truck.unloadAskedAt;
  db.prepare("UPDATE trucks SET collectedL = ROUND(collectedL + ?, 1), unloadAskedL = unloadAskedL + ? WHERE id = ?").run(added, isBeforeAsked ? added : 0, truck.id);
}

// The driver says that it is empty. What is collected until the handler confirms stays in the truck.
export const askUnload = (truckId) =>
  db.prepare("UPDATE trucks SET unloadAskedL = collectedL, unloadAskedAt = ? WHERE id = ? AND unloadAskedAt IS NULL").run(now(), truckId);

// isAsked: empty since the driver said so, and not only since now. Returns the litres that were unloaded.
export function emptyTruck({ id, collectedL, unloadAskedAt, unloadAskedL }, isAsked) {
  const unloaded = isAsked && unloadAskedAt ? Math.min(collectedL, unloadAskedL) : collectedL;
  db.prepare("UPDATE trucks SET collectedL = ROUND(collectedL - ?, 1), unloadedAt = ?, unloadAskedAt = NULL, unloadAskedL = NULL WHERE id = ?")
    .run(unloaded, isAsked && unloadAskedAt ? unloadAskedAt : now(), id);
  return round(unloaded);
}
