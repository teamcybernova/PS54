// Every decision about a stop, by the sensor or by the handler. Rows are never changed.
import { db } from "../database/db.js";

// actor: "sensor", "system" or the handler's username. reason: a short code. note: the handler's own words.
export function logDecision({ binId, driverId, result, reason = null, level = null, baseline = null, distanceM = null, actor, note = null, details = null }) {
  const bin = db.prepare("SELECT location FROM bins WHERE id = ?").get(binId ?? "");
  const driver = db.prepare("SELECT name FROM drivers WHERE id = ?").get(driverId ?? "");
  db.prepare(
    `INSERT INTO decisions (at, binId, location, driverId, driverName, result, reason, level, baseline, distanceM, actor, note, details)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(new Date().toISOString(), binId ?? null, bin?.location ?? null, driverId ?? null, driver?.name ?? null, result, reason, level, baseline, distanceM, actor, note, details && JSON.stringify(details));
}

export const getDecisions = (limit = 50) =>
  db.prepare("SELECT number, at, binId, location, driverName, result, reason, level, baseline, distanceM, actor, note FROM decisions ORDER BY number DESC LIMIT ?").all(limit);
