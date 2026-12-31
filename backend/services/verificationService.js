// A driver who marks a stop as collected only makes a claim. The stop becomes "Verifying" and stays
// locked until 3 new sensor readings prove it, or the handler decides. The clock never approves anything.
import { db, inTransaction } from "../database/db.js";
import { VERIFY_READING_SECONDS } from "../config.js";
import { AppError } from "../middleware/errorHandler.js";
import { getBin, isReal, updateBin } from "./binService.js";
import { describeSensor } from "./deviceService.js";
import { logDecision, getDecisions } from "./decisionLog.js";
import { addRemoved, truckOf } from "./loadService.js";
import { addReading } from "./readingService.js";
import { getSetting } from "./settingsService.js";
import { judge } from "./verificationRules.js";

// state: "waiting" (for readings), "review" or "partly" (for the handler), and then one of
// "verified", "rejected", "approved", "released", "cancelled".
const OPEN = "('waiting', 'review', 'partly')";
const now = () => new Date().toISOString();

export const openCheck = (binId) => db.prepare(`SELECT * FROM verifications WHERE binId = ? AND state IN ${OPEN}`).get(binId);

const lastReading = (binId) => db.prepare("SELECT number, at FROM readings WHERE binId = ? ORDER BY number DESC LIMIT 1").get(binId);

// Only readings that arrived after the driver pressed the button, newest first.
const newLevels = ({ binId, afterReading }) =>
  db.prepare("SELECT level FROM readings WHERE binId = ? AND number > ? AND accepted = 1 AND source <> 'manual' ORDER BY number DESC LIMIT 20")
    .all(binId, afterReading).map((row) => row.level);

// The fullest level since the driver got this stop, so emptying it before pressing the button counts.
function baselineOf(bin) {
  const { assignedAt, levelAtStart } = db.prepare("SELECT assignedAt, levelAtStart FROM assignments WHERE binId = ?").get(bin.id);
  const { top } = db.prepare("SELECT MAX(level) AS top FROM readings WHERE binId = ? AND accepted = 1 AND at >= ?").get(bin.id, assignedAt);
  return Math.max(bin.fillPercentage, levelAtStart ?? 0, top ?? 0);
}

// problem: null, "noGps" or "farAway". Then the sensor may not approve it, only the handler.
export function startCheck(bin, driverId, { distanceM, problem, actionAt = now() }) {
  const baseline = baselineOf(bin);
  updateBin(bin.id, { status: "Verifying" }, { verdict: true });
  const reason = problem ?? (["offline", "waiting", "faulty"].includes(describeSensor(bin.id).state) ? "sensorOffline" : null);
  const { lastInsertRowid } = db.prepare(
    `INSERT INTO verifications (binId, driverId, truckId, state, baseline, distanceM, afterReading, actionAt, startedAt) VALUES (?, ?, ?, 'waiting', ?, ?, ?, ?, ?)`
  ).run(bin.id, driverId, truckOf(driverId)?.id ?? null, baseline, distanceM ?? null, lastReading(bin.id)?.number ?? 0, actionAt, now());
  const check = db.prepare("SELECT * FROM verifications WHERE number = ?").get(lastInsertRowid);
  if (reason) finish(check, { state: "review", reason }, "sensor");
  return Number(lastInsertRowid);
}

const STATUS_AFTER = {
  verified: "Collected", approved: "Collected", partly: "Partly collected", rejected: "Collection Required",
  released: "Collection Required", cancelled: "Collection Required",
};

// What is left in the dustbin, or null when nobody knows.
// Without 3 readings, the last known level is the best there is.
function levelAfter(check, state) {
  if (check.level !== null) return check.level;
  const { fillPercentage } = getBin(check.binId);
  const hasFallen = check.baseline - fillPercentage >= getSetting("minDrop");
  return state !== "approved" || hasFallen ? fillPercentage : null;
}

// Saves the new state, changes the dustbin and writes the log.
function finish(check, { state, reason = null, level = check.level, note = null }, actor) {
  const isOpen = state === "review" || state === "partly";
  if (state !== "review" && state !== "cancelled") addRemoved(check, level);
  db.prepare("UPDATE verifications SET state = ?, reason = ?, level = ?, note = ?, endedAt = ?, decidedBy = ? WHERE number = ?")
    .run(state, reason, level, note, isOpen ? null : now(), actor, check.number);
  const limits = Object.fromEntries(["verifiedMax", "partlyMax", "minDrop", "gpsMetres"].map((name) => [name, getSetting(name)]));
  logDecision({ binId: check.binId, driverId: check.driverId, result: state, reason, level, baseline: check.baseline, distanceM: check.distanceM, actor, note, details: limits });
  if (!STATUS_AFTER[state]) return;

  const changes = { status: STATUS_AFTER[state] };
  // The handler says it is empty. A simulated sensor believes that; a real one keeps measuring.
  if (state === "approved" && check.state !== "partly" && !isReal(check.binId) && getBin(check.binId).fillPercentage > getSetting("partlyMax")) changes.fillPercentage = 0;
  updateBin(check.binId, changes, { verdict: true, collectedFrom: check.baseline, distanceM: check.distanceM });
}

// Looks at every stop that waits for readings. Called after each reading and by the clock.
export function runChecks() {
  for (const { number } of db.prepare("SELECT number FROM verifications WHERE state = 'waiting'").all()) {
    inTransaction(() => {
      const check = db.prepare("SELECT * FROM verifications WHERE number = ? AND state = 'waiting'").get(number);
      if (!check) return;
      const verdict = judge({ baseline: check.baseline, levels: newLevels(check) }, { verifiedMax: getSetting("verifiedMax"), partlyMax: getSetting("partlyMax"), minDrop: getSetting("minDrop") });
      if (verdict) finish(check, verdict, "sensor");
      else if (Date.now() - Date.parse(check.startedAt) >= getSetting("verifyMinutes") * 60_000) finish(check, { state: "review", reason: "timeout" }, "sensor");
    });
  }
}

// While a stop is being checked, its simulated sensor reports more often, as the ESP32 does.
export function reportForChecks() {
  for (const { binId } of db.prepare("SELECT binId FROM verifications WHERE state = 'waiting'").all()) {
    if (isReal(binId)) continue;
    if (Date.now() - Date.parse(lastReading(binId)?.at ?? 0) >= VERIFY_READING_SECONDS * 1000) {
      addReading(binId, getBin(binId).fillPercentage, "simulated");
    }
  }
}

// ---- The handler ----

const reasonOf = (check) => (check.state === "partly" ? "partly" : check.reason);

const REASON_LENGTH = { min: 3, max: 200 };

// Only for a stop that is in review: the sensor or GPS could not prove it.
export function decide(number, approve, reason, actor) {
  if (typeof approve !== "boolean") throw new AppError(400, "approve must be true or false.");
  const note = typeof reason === "string" ? reason.trim() : "";
  if (note.length < REASON_LENGTH.min || note.length > REASON_LENGTH.max) {
    throw new AppError(400, `Enter a reason (${REASON_LENGTH.min} to ${REASON_LENGTH.max} characters).`, undefined, "needsReason");
  }
  inTransaction(() => {
    const check = db.prepare(`SELECT * FROM verifications WHERE number = ? AND state IN ${OPEN}`).get(Number(number) || 0);
    if (!check) throw new AppError(409, "This was already decided.", undefined, "alreadyDecided");
    if (check.state === "waiting") throw new AppError(409, "The sensor is still checking this stop.", undefined, "notInReview");
    const state = approve ? "approved" : "rejected";
    finish(check, { state, reason: reasonOf(check), level: levelAfter(check, state), note }, actor);
  });
}

// The handler took the stop away.
export function endCheck(binId, state, actor = "handler") {
  const check = openCheck(binId);
  if (check) finish(check, { state, reason: reasonOf(check), level: levelAfter(check, state) }, actor);
}

export function cancelCheck(number, driverId, actor) {
  const check = db.prepare("SELECT * FROM verifications WHERE number = ? AND driverId = ? AND state IN ('waiting', 'review')").get(number, driverId);
  if (check) finish(check, { state: "cancelled" }, actor);
  return Boolean(check);
}

// Demo control: the simulated dustbin is emptied down to this level, as if somebody tipped it out.
export function simulateEmptying(binId, level = 5) {
  if (typeof level !== "number" || !(level >= 0 && level <= 100)) throw new AppError(400, "level must be a number from 0 to 100.");
  const bin = updateBin(binId, { fillPercentage: level }, { source: "simulated" });
  runChecks();
  return getBin(bin.id);
}

// ---- Reading ----

export function getReviews() {
  const verifications = db.prepare(
    `SELECT verifications.*, bins.location, bins.fillPercentage, drivers.name AS driverName
     FROM verifications JOIN bins ON bins.id = binId JOIN drivers ON drivers.id = driverId
     WHERE state IN ${OPEN} ORDER BY number`
  ).all().map(({ afterReading, ...check }) => ({ ...check, isReal: isReal(check.binId), readings: newLevels({ ...check, afterReading }).slice(0, 5) }));
  return { verifications, log: getDecisions() };
}

// For the driver's screen: what happens with each stop that was marked, and which were rejected.
export function checksOf(driverId) {
  const latest = db.prepare(
    `SELECT binId, state, reason, note, level, startedAt FROM verifications
     WHERE number IN (SELECT MAX(v.number) FROM verifications v JOIN assignments a ON a.binId = v.binId AND a.driverId = v.driverId
                      WHERE v.driverId = ? AND v.startedAt >= a.assignedAt GROUP BY v.binId)`
  ).all(driverId);
  const pick = (states) => Object.fromEntries(latest.filter((check) => states.includes(check.state)).map(({ binId, ...rest }) => [binId, rest]));
  return { checks: pick(["waiting", "review", "partly"]), rejected: pick(["rejected"]) };
}
