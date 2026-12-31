// Every decision about a stop, by the sensor or by the handler. Rows are never changed.
import { db } from "../database/db.js";
import { AppError } from "../middleware/errorHandler.js";

const REASON_LENGTH = { min: 3, max: 200 };

// The handler's own words for a decision. Returns them without spaces around them.
export function checkReason(reason) {
  const note = typeof reason === "string" ? reason.trim() : "";
  if (note.length < REASON_LENGTH.min || note.length > REASON_LENGTH.max) {
    throw new AppError(400, `Enter a reason (${REASON_LENGTH.min} to ${REASON_LENGTH.max} characters).`, undefined, "needsReason");
  }
  return note;
}

// actor: "sensor", "system" or the handler's username. reason: a short code. note: the handler's own words.
export function logDecision({ binId, driverId, result, reason = null, level = null, baseline = null, distanceM = null, actor, note = null, details = null }) {
  const bin = db.prepare("SELECT location FROM bins WHERE id = ?").get(binId ?? "");
  const driver = db.prepare("SELECT name FROM drivers WHERE id = ?").get(driverId ?? "");
  db.prepare(
    `INSERT INTO decisions (at, binId, location, driverId, driverName, result, reason, level, baseline, distanceM, actor, note, details)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(new Date().toISOString(), binId ?? null, bin?.location ?? null, driverId ?? null, driver?.name ?? null, result, reason, level, baseline, distanceM, actor, note, details && JSON.stringify(details));
}

// fromName: who had the stop before a handover.
export const getDecisions = (limit = 50) =>
  db.prepare("SELECT number, at, binId, location, driverName, json_extract(details, '$.fromName') AS fromName, result, reason, level, baseline, distanceM, actor, note FROM decisions ORDER BY number DESC LIMIT ?").all(limit);
