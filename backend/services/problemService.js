// "Can't collect": the driver says why, and the handler decides what happens next.
import { db, inTransaction } from "../database/db.js";
import { AppError } from "../middleware/errorHandler.js";
import { assignWaitingBins, ownerOf, releaseStops, stopsOf, unlock } from "./assignmentService.js";
import { getBin } from "./binService.js";
import { logDecision } from "./decisionLog.js";
import { setDuty } from "./fleetService.js";
import { limitOf, truckOf } from "./loadService.js";
import { lastLevel } from "./readingService.js";
import { savePhoto } from "./photoService.js";

export const PROBLEM_TYPES = ["blocked", "damaged", "truckFull", "breakdown"];

// Open: not decided, and the same driver still has the stop.
const OPEN = `FROM problems JOIN assignments a ON a.binId = problems.binId AND a.driverId = problems.driverId
  WHERE decision IS NULL AND createdAt >= a.assignedAt`;

export function reportProblem(driverId, binId, { type, photo, actionAt }) {
  if (!PROBLEM_TYPES.includes(type)) throw new AppError(400, `type must be one of: ${PROBLEM_TYPES.join(", ")}.`);
  return inTransaction(() => {
    const bin = getBin(binId);
    if (ownerOf(bin.id) !== driverId) throw new AppError(403, "This dustbin is not on your route.", undefined, "notYourStop");
    if (bin.status !== "Collection Required") throw new AppError(409, "This stop is already being checked.", undefined, "beingChecked");
    if (db.prepare(`SELECT 1 ${OPEN} AND problems.binId = ?`).get(bin.id)) throw new AppError(409, "This stop was already reported.", undefined, "alreadyReported");
    const reading = lastLevel(bin.id); // what the sensor says now, for the handler to compare
    const { lastInsertRowid } = db.prepare(
      "INSERT INTO problems (binId, driverId, type, photoId, actionAt, createdAt, readingNumber, readingLevel, readingAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
    ).run(bin.id, driverId, type, savePhoto(photo), actionAt, new Date().toISOString(), reading?.number ?? null, reading?.level ?? null, reading?.at ?? null);
    return { number: Number(lastInsertRowid), binId: bin.id, type };
  });
}

export const getProblems = () =>
  db.prepare(
    `SELECT open.*, bins.location, bins.fillPercentage, drivers.name AS driverName
     FROM (SELECT problems.* ${OPEN}) AS open JOIN bins ON bins.id = open.binId JOIN drivers ON drivers.id = open.driverId ORDER BY number`
  ).all();

export const problemsOf = (driverId) =>
  Object.fromEntries(db.prepare(`SELECT problems.binId, type ${OPEN} AND problems.driverId = ?`).all(driverId).map((row) => [row.binId, { type: row.type }]));

const activeStops = (driverId) => stopsOf(driverId).filter((bin) => bin.status === "Collection Required").map((bin) => bin.id);

const DECISIONS = {
  keep() {}, // the driver tries again
  release: ({ binId, driverId }) => releaseStops(driverId, [binId]),
  // Nobody can collect it now, for example until it is repaired.
  hold({ binId }) {
    unlock(binId);
    db.prepare("UPDATE bins SET onHold = 1 WHERE id = ?").run(binId);
  },
  // The truck is fuller than calculated: nothing more fits before it is unloaded.
  full({ driverId }) {
    const truck = truckOf(driverId);
    if (truck) db.prepare("UPDATE trucks SET collectedL = MAX(collectedL, ?) WHERE id = ?").run(limitOf(truck) ?? 0, truck.id);
    for (const id of activeStops(driverId)) unlock(id);
  },
  releaseAll({ driverId }) {
    releaseStops(driverId, activeStops(driverId)); // first, so there is nothing left for an alert
    setDuty(driverId, false);
  },
};

export function decideProblem(number, decision, actor) {
  if (!Object.hasOwn(DECISIONS, decision)) throw new AppError(400, `decision must be one of: ${Object.keys(DECISIONS).join(", ")}.`);
  inTransaction(() => {
    const problem = db.prepare(`SELECT problems.* ${OPEN} AND problems.number = ?`).get(Number(number) || 0);
    if (!problem) throw new AppError(409, "This was already decided.", undefined, "alreadyDecided");
    closeProblem(problem.number, decision, actor);
    logDecision({ ...problem, result: `problem-${decision}`, reason: problem.type, actor });
    DECISIONS[decision](problem);
    assignWaitingBins();
  });
}

const closeProblem = (number, decision, actor) =>
  db.prepare("UPDATE problems SET decision = ?, decidedBy = ?, decidedAt = ? WHERE number = ?").run(decision, actor, new Date().toISOString(), number);

export function endHold(binId) {
  const bin = getBin(binId);
  inTransaction(() => {
    db.prepare("UPDATE bins SET onHold = 0 WHERE id = ?").run(bin.id);
    assignWaitingBins();
  });
}
