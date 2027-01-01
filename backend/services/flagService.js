// What looks wrong with the readings of a dustbin, until more readings or the handler settle it.
//   jump     Suspect: the level rose too much in one step. The dustbin keeps its old level.
//   fast     it fills much faster than usual. Only a question for the handler.
//   cleaning the sensor must be cleaned or checked: still full after a collection, or the handler says it is wrong.
// holds = 1: no driver is sent to this dustbin. sensorCheckService.js has the rules.
import { db } from "../database/db.js";
import { logDecision } from "./decisionLog.js";

const now = () => new Date().toISOString();

// The dustbins that no driver gets, for use inside another query.
export const HELD = "(SELECT binId FROM sensorFlags WHERE holds = 1 AND closedAt IS NULL)";
export const isHeld = (binId) => Boolean(db.prepare("SELECT 1 FROM sensorFlags WHERE binId = ? AND holds = 1 AND closedAt IS NULL").get(binId));

export const openFlag = (binId, kind) => db.prepare("SELECT * FROM sensorFlags WHERE binId = ? AND kind = ? AND closedAt IS NULL").get(binId, kind);

export function raiseFlag(binId, kind, { holds = false, level, levelBefore = null, readingNumber = null, cause = null, times = null, actor = "sensor" }) {
  if (openFlag(binId, kind)) return;
  db.prepare("INSERT INTO sensorFlags (binId, kind, holds, level, levelBefore, readingNumber, cause, times, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .run(binId, kind, holds ? 1 : 0, level, levelBefore, readingNumber, cause, times, now());
  logDecision({ binId, result: `flag-${kind}`, reason: cause, level, baseline: levelBefore, actor });
}

// decision: "confirmed" or "normal" (more readings settled it), "right", "wrong" or "cleaned" (the handler).
export function closeFlag(flag, decision, actor = "sensor") {
  if (!flag) return;
  db.prepare("UPDATE sensorFlags SET closedAt = ?, decision = ?, decidedBy = ? WHERE number = ?").run(now(), decision, actor, flag.number);
  logDecision({ binId: flag.binId, result: `flag-${decision}`, reason: `flag-${flag.kind}`, level: flag.level, baseline: flag.levelBefore, actor });
}

const FIELDS = "number, binId, kind, holds, level, levelBefore, cause, times, createdAt";
const readable = (flag) => ({ ...flag, holds: flag.holds === 1 });

// { binId: [flags] }
export function flagsByBin() {
  const all = db.prepare(`SELECT ${FIELDS} FROM sensorFlags WHERE closedAt IS NULL ORDER BY number`).all().map(readable);
  return Object.groupBy(all, (flag) => flag.binId);
}

// For the handler, together with what people say about the same dustbin.
export function getFlags() {
  const reports = db.prepare("SELECT binId, 'citizen-' || kind AS reason, photoId, lastAt AS at FROM citizenReports WHERE decision IS NULL").all();
  const problems = db.prepare(
    `SELECT problems.binId, type AS reason, photoId, actionAt AS at FROM problems JOIN assignments a ON a.binId = problems.binId AND a.driverId = problems.driverId
     WHERE decision IS NULL AND createdAt >= a.assignedAt`
  ).all();
  return db.prepare(
    `SELECT ${FIELDS.split(", ").map((name) => `sensorFlags.${name}`).join(", ")}, bins.location, bins.fillPercentage FROM sensorFlags JOIN bins ON bins.id = binId
     WHERE closedAt IS NULL ORDER BY holds DESC, number`
  ).all().map((flag) => ({ ...readable(flag), evidence: [...reports, ...problems].filter((item) => item.binId === flag.binId) }));
}
