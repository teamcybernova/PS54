// IS THIS READING TRUE? The rules for strange levels. All limits are on the Settings page.
import { db, inTransaction } from "../database/db.js";
import { COLLECTION_REQUIRED_AT, PICKUP_MIN_DROP, SENSOR_CONFIRM_WITHIN, SENSOR_JUMP } from "../config.js";
import { AppError } from "../middleware/errorHandler.js";
import { assignWaitingBins, ownerOf, unlock } from "./assignmentService.js";
import { getBin, isReal, updateBin } from "./binService.js";
import { logDecision } from "./decisionLog.js";
import { closeFlag, HELD, openFlag, raiseFlag } from "./flagService.js";
import { compareSpeed } from "./predictionService.js";
import { acceptReadings, addReading, lastLevel, refuseReading } from "./readingService.js";
import { getSetting } from "./settingsService.js";

const now = () => new Date().toISOString();
const ago = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();
const BEING_CHECKED = ["Verifying", "Partly collected"];
const isFull = (level) => level >= COLLECTION_REQUIRED_AT;

// ---- Before a level is used ----

// The newest readings in a row that were ignored as a jump and say about the same as this level.
function agreeing(binId, level, source) {
  const rows = db.prepare("SELECT number, level, reason FROM readings WHERE binId = ? AND source = ? ORDER BY number DESC LIMIT 20").all(binId, source);
  const end = rows.findIndex((row) => row.reason !== "jump" || Math.abs(row.level - level) > SENSOR_CONFIRM_WITHIN);
  return (end === -1 ? rows : rows.slice(0, end)).map((row) => row.number);
}

// Decides about one reading. usual: the last level that counted, or null when there is none.
// Returns { accepted: false } after writing the reading down, or { accepted: true, since }.
// since: when a jump that is confirmed now was first seen.
export function checkLevel(bin, level, source, { usual = bin.fillPercentage, distanceCm = null } = {}) {
  if (usual === null) return { accepted: true };
  const isRise = level - usual > getSetting("suspectJump");
  // A simulated dustbin is emptied in one step, and the system knows that this is true.
  const isDrop = source === "sensor" && usual - level > SENSOR_JUMP;
  if (!isRise && !isDrop) return { accepted: true };

  const refuse = () => addReading(bin.id, level, source, { distanceCm, reason: "jump" });
  const same = agreeing(bin.id, level, source);
  if (isDrop || BEING_CHECKED.includes(bin.status)) {
    // One strange level can be a hand or a bag in front of the sensor. Twice the same is a real change.
    if (same.length > 0) return acceptReadings(same), { accepted: true };
    return refuse(), { accepted: false };
  }

  const readingNumber = refuse();
  if (openFlag(bin.id, "cleaning")) return { accepted: false }; // this sensor is not believed now
  const flag = openFlag(bin.id, "jump");
  if (same.length < getSetting("suspectReadings")) {
    if (flag && same.length > 0) db.prepare("UPDATE sensorFlags SET level = ?, readingNumber = ? WHERE number = ?").run(level, readingNumber, flag.number);
    // Another level than before: the counting starts again.
    else if (flag) db.prepare("UPDATE sensorFlags SET level = ?, readingNumber = ?, createdAt = ? WHERE number = ?").run(level, readingNumber, now(), flag.number);
    else raiseFlag(bin.id, "jump", { holds: true, level, levelBefore: usual, readingNumber });
    return { accepted: false };
  }
  if (isFull(level) && justCollected(bin.id)) {
    closeFlag(flag, "confirmed");
    raiseFlag(bin.id, "cleaning", { holds: true, level, levelBefore: usual, readingNumber, cause: "fullAfter" });
    return { accepted: false };
  }
  db.prepare("DELETE FROM readings WHERE number = ?").run(readingNumber); // it is written down again when it is used
  acceptReadings(same);
  closeFlag(flag, "confirmed");
  return { accepted: true, since: flag?.createdAt };
}

// ---- After a level was used ----

// The last collection that the sensor verified or the handler approved, if it was a short time ago.
const justCollected = (binId) =>
  db.prepare("SELECT * FROM verifications WHERE binId = ? AND state IN ('verified', 'approved') AND endedAt >= ? ORDER BY number DESC LIMIT 1").get(binId, ago(getSetting("cleanMinutes")));

// Called for every reading of a sensor that counted. old: the dustbin before it.
export function noteLevel(old, level, source) {
  closeFlag(openFlag(old.id, "jump"), "normal");
  const cleaning = openFlag(old.id, "cleaning");
  if (cleaning?.holds && !isFull(level)) closeFlag(cleaning, "normal");
  const fast = openFlag(old.id, "fast");
  if (fast && level <= fast.level - PICKUP_MIN_DROP) closeFlag(fast, "normal"); // it was emptied
  if (source === "demo" || BEING_CHECKED.includes(old.status) || cleaning) return;
  if (!noteStillFull(old, level) && !fast) noteFast(old, level);
}

// It never came down after a collection that was verified or approved.
function noteStillFull(old, level) {
  const check = isFull(level) && isFull(old.fillPercentage) && justCollected(old.id);
  if (!check) return false;
  const { lowest } = db.prepare("SELECT MIN(level) AS lowest FROM readings WHERE binId = ? AND number > ? AND accepted = 1").get(old.id, check.afterReading);
  const isKnown = db.prepare("SELECT 1 FROM sensorFlags WHERE binId = ? AND kind = 'cleaning' AND decision = 'right' AND closedAt >= ?").get(old.id, check.endedAt);
  if (!isFull(lowest) || isKnown) return false;
  raiseFlag(old.id, "cleaning", { holds: true, level, levelBefore: check.baseline, readingNumber: lastLevel(old.id).number, cause: "fullAfter" });
  return true;
}

function noteFast(old, level) {
  const since = ago(getSetting("fastMinutes"));
  // Asked once until the dustbin is collected, or the next day. A jump that was confirmed is not asked about twice.
  const isKnown = db.prepare(
    `SELECT 1 FROM sensorFlags WHERE binId = :id AND (kind = 'jump' AND closedAt >= :since OR kind = 'fast' AND createdAt >= :day
       AND createdAt >= COALESCE((SELECT MAX(collectedAt) FROM collections WHERE binId = :id), ''))`
  ).get({ id: old.id, since, day: ago(24 * 60) });
  if (isKnown) return;
  const found = compareSpeed(old.id, since);
  if (!found || found.rise < getSetting("fastMinRise") || found.times < getSetting("fastFactor")) return;
  raiseFlag(old.id, "fast", { level, levelBefore: Math.round((level - found.rise) * 10) / 10, readingNumber: lastLevel(old.id).number, times: Math.min(99, Math.round(found.times * 10) / 10) });
}

// A dustbin that stayed high for long enough counts as full now. Called by the clock.
export function confirmFull() {
  const ready = db.prepare(`SELECT id FROM bins WHERE status IN ('Pending', 'Collected') AND fullSince <= ? AND id NOT IN ${HELD}`).all(ago(getSetting("fullMinutes")));
  if (ready.length === 0) return;
  inTransaction(() => {
    for (const { id } of ready) db.prepare("UPDATE bins SET status = 'Collection Required' WHERE id = ?").run(id);
    assignWaitingBins();
  });
}

// ---- The handler ----

// "right": the reading is true. "wrong": it is not, so the sensor must be checked. "cleaned": that was done.
const CHOICES = { jump: ["right", "wrong"], fast: ["right", "wrong"], cleaning: ["right", "cleaned"] };

export function decideFlag(number, decision, actor) {
  inTransaction(() => {
    const flag = db.prepare("SELECT * FROM sensorFlags WHERE number = ? AND closedAt IS NULL").get(Number(number) || 0);
    if (!flag) throw new AppError(409, "This was already decided.", undefined, "alreadyDecided");
    if (!CHOICES[flag.kind].includes(decision)) throw new AppError(400, `decision must be one of: ${CHOICES[flag.kind].join(", ")}.`);
    settle(flag, decision, actor);
    assignWaitingBins();
  });
}

function settle(flag, decision, actor) {
  closeFlag(flag, decision, actor);
  if (decision === "wrong") distrust(flag.binId, flag, actor);
  else if (decision === "right" && flag.kind !== "fast") believe(flag);
  // The next readings of the clean sensor decide, not the old level.
  else if (decision === "cleaned") startAgain(flag.binId);
}

// The level counts, and a full dustbin needs no more waiting: the handler is sure.
function believe({ binId, level, readingNumber }) {
  const reading = db.prepare("SELECT reason FROM readings WHERE number = ?").get(readingNumber ?? 0);
  if (reading?.reason) acceptReadings([readingNumber]);
  if (reading?.reason === "jump") {
    updateBin(binId, { fillPercentage: level }, { source: isReal(binId) ? "sensor" : "simulated", isWritten: true });
  }
  const bin = getBin(binId);
  if (isFull(bin.fillPercentage) && ["Pending", "Collected"].includes(bin.status)) updateBin(binId, { status: "Collection Required" }, { verdict: true });
}

// The reading is not true. If it made the dustbin full, nobody has to go there.
function distrust(binId, { level, levelBefore = null, readingNumber }, actor) {
  const bin = getBin(binId);
  const wasUsed = refuseReading(readingNumber);
  raiseFlag(binId, "cleaning", { holds: isFull(level), level, levelBefore, readingNumber, cause: "saidWrong", actor });
  if (wasUsed && isFull(level) && !bin.wanted && bin.status === "Collection Required" && ownerOf(binId)) unlock(binId);
}

function startAgain(binId) {
  db.prepare("UPDATE bins SET fullSince = ? WHERE id = ? AND fullSince IS NOT NULL").run(now(), binId);
  db.prepare(
    `UPDATE bins SET status = 'Pending', fullSince = ? WHERE id = ? AND status = 'Collection Required' AND wanted = 0 AND onHold = 0
       AND fillPercentage >= ? AND id NOT IN (SELECT binId FROM assignments)`
  ).run(now(), binId, COLLECTION_REQUIRED_AT);
}

// ---- Reports and photos ----

const SOURCES = { report: { table: "citizenReports", reason: (row) => `citizen-${row.kind}` }, problem: { table: "problems", reason: (row) => row.type } };

// The handler compares a report (and its photo) with what the sensor said at that time.
export function answerReading(source, number, isRight, actor) {
  if (typeof isRight !== "boolean") throw new AppError(400, "isRight must be true or false.");
  const { table, reason } = SOURCES[source];
  inTransaction(() => {
    const row = db.prepare(`SELECT * FROM ${table} WHERE number = ? AND decision IS NULL`).get(Number(number) || 0);
    if (!row || row.readingAnswer) throw new AppError(409, "This was already decided.", undefined, "alreadyDecided");
    if (row.readingLevel === null) throw new AppError(409, "There was no reading at that time.", undefined, "noReading");
    db.prepare(`UPDATE ${table} SET readingAnswer = ? WHERE number = ?`).run(isRight ? "right" : "wrong", row.number);
    logDecision({ binId: row.binId, driverId: row.driverId, result: isRight ? "flag-right" : "flag-wrong", reason: reason(row), level: row.readingLevel, actor });

    // The answer also settles a flag about the same level.
    const isSame = (flag) => flag && Math.abs(flag.level - row.readingLevel) <= SENSOR_CONFIRM_WITHIN;
    const [jump, cleaning] = ["jump", "cleaning"].map((kind) => openFlag(row.binId, kind));
    if (isSame(jump)) settle(jump, isRight ? "right" : "wrong", actor);
    else if (isRight && isSame(cleaning)) settle(cleaning, "right", actor);
    else if (!isRight && !cleaning) distrust(row.binId, { level: row.readingLevel, readingNumber: row.readingNumber }, actor);
    assignWaitingBins();
  });
}
