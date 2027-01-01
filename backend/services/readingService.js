// The history of every fill level that a sensor (real or simulated) reported.
import { db } from "../database/db.js";
import { READINGS_KEEP_DAYS } from "../config.js";

// source: "sensor" (real), "simulated", "demo" (a demo button) or "manual" (typed by the handler).
// A reading that is not accepted is kept with its reason, but nothing else uses it.
export function addReading(binId, level, source, { distanceCm = null, reason = null } = {}) {
  return Number(db.prepare("INSERT INTO readings (binId, level, distanceCm, source, accepted, reason, at) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .run(binId, level, distanceCm, source, reason ? 0 : 1, reason, new Date().toISOString()).lastInsertRowid);
}

// Ignored readings that turned out to be true.
export function acceptReadings(numbers) {
  for (const number of numbers) db.prepare("UPDATE readings SET accepted = 1, reason = NULL WHERE number = ?").run(number);
}
// The handler says that this one is wrong. Returns whether it was used until now.
export const refuseReading = (number) =>
  db.prepare("UPDATE readings SET accepted = 0, reason = 'saidWrong' WHERE number = ? AND accepted = 1").run(number ?? 0).changes === 1;

// The newest level that was measured, also a strange one.
export const lastLevel = (binId) =>
  db.prepare("SELECT number, level, at FROM readings WHERE binId = ? AND level IS NOT NULL AND (accepted = 1 OR reason = 'jump') ORDER BY number DESC LIMIT 1").get(binId);

// Newest first.
export const getReadings = (binId, limit = 200) =>
  db.prepare("SELECT level, distanceCm, source, accepted, reason, at FROM readings WHERE binId = ? ORDER BY number DESC LIMIT ?")
    .all(binId, limit).map((row) => ({ ...row, accepted: row.accepted === 1 }));

export const removeOldReadings = () =>
  db.prepare("DELETE FROM readings WHERE at < ?").run(new Date(Date.now() - READINGS_KEEP_DAYS * 86_400_000).toISOString());
