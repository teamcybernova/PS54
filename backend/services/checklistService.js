// The checklist before a shift: fuel, tyres, brakes and lifting system. Everything OK: the driver can go on
// duty. Otherwise the handler decides first. After a rejection the same truck needs the handler again, also when
// the next checklist says that everything is OK, and whoever drives it.
import { db, inTransaction } from "../database/db.js";
import { CHECKLIST_VALID_HOURS } from "../config.js";
import { AppError } from "../middleware/errorHandler.js";
import { checkReason, logDecision } from "./decisionLog.js";
import { truckOf } from "./loadService.js";
import { tellHandlersChecklist } from "./smsService.js";

export const PARTS = ["fuel", "tyres", "brakes", "lift"];
const now = () => new Date().toISOString();
const read = (row) => row && { ...row, items: JSON.parse(row.items) };

const lastOfTruck = (truckId) => db.prepare("SELECT * FROM shiftChecks WHERE truckId = ? ORDER BY number DESC LIMIT 1").get(truckId);
// Somebody found a problem, and the handler has not approved it.
export const isStopped = (truckId) => ["waiting", "rejected"].includes(lastOfTruck(truckId)?.state);

// The checklist that lets this driver go on duty with this truck now. It counts for one shift.
function usableCheck(driverId, truckId) {
  if (isStopped(truckId)) return undefined;
  return db.prepare(
    `SELECT * FROM shiftChecks WHERE driverId = ? AND truckId = ? AND usedAt IS NULL AND state IN ('passed', 'approved') AND COALESCE(decidedAt, createdAt) > ?
     ORDER BY number DESC LIMIT 1`
  ).get(driverId, truckId, new Date(Date.now() - CHECKLIST_VALID_HOURS * 3_600_000).toISOString());
}

// For the driver's page: what was decided about the last checklist, and whether it can be used.
export function checklistOf(driverId) {
  const truck = truckOf(driverId);
  const last = truck && db.prepare("SELECT number, truckId, state, items, note, reason, createdAt, usedAt FROM shiftChecks WHERE driverId = ? AND truckId = ? ORDER BY number DESC LIMIT 1").get(driverId, truck.id);
  if (!last || last.usedAt) return null;
  const { usedAt, truckId, ...check } = read(last);
  return { ...check, isUsable: Boolean(usableCheck(driverId, truck.id)) };
}

export function saveChecklist(driverId, { items, note }) {
  if (!items || PARTS.some((part) => typeof items[part] !== "boolean")) throw new AppError(400, `items must say true or false for: ${PARTS.join(", ")}.`);
  if (note !== undefined && (typeof note !== "string" || note.length > 200)) throw new AppError(400, "note must be a text of 200 characters at most.");
  return inTransaction(() => {
    const driver = db.prepare("SELECT * FROM drivers WHERE id = ?").get(driverId);
    if (driver.isOnline) throw new AppError(409, "You are already on duty.");
    const truck = truckOf(driverId);
    if (!truck) throw new AppError(409, "Assign a truck first.", undefined, "needsTruck");
    const before = lastOfTruck(truck.id);
    if (before?.state === "waiting" && before.driverId === driverId) throw new AppError(409, "The handler must decide about your checklist first.", undefined, "checklistWaits");

    const state = PARTS.every((part) => items[part]) && !isStopped(truck.id) ? "passed" : "waiting";
    const answers = Object.fromEntries(PARTS.map((part) => [part, items[part]]));
    db.prepare("INSERT INTO shiftChecks (driverId, driverName, truckId, plate, items, note, state, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .run(driverId, driver.name, truck.id, truck.plate, JSON.stringify(answers), note?.trim() || null, state, now());
    if (state === "waiting") tellHandlersChecklist(driver, truck, PARTS.filter((part) => !answers[part]));
    return checklistOf(driverId);
  });
}

// A driver goes on duty: one checklist is used up.
export function useChecklist(driverId) {
  const truck = truckOf(driverId);
  if (!truck) return; // going on duty says what is missing
  const check = usableCheck(driverId, truck.id);
  if (!check) {
    if (lastOfTruck(truck.id)?.state === "waiting") throw new AppError(409, "The handler must decide about the checklist first.", undefined, "checklistWaits");
    throw new AppError(409, "Fill in the shift checklist first.", undefined, "needsChecklist");
  }
  db.prepare("UPDATE shiftChecks SET usedAt = ? WHERE number = ?").run(now(), check.number);
}

// The handler puts a driver on duty. Not with a truck that has a known problem. Without a checklist it is written down.
export function skipChecklist(driverId, actor) {
  const truck = truckOf(driverId);
  if (!truck) return;
  if (isStopped(truck.id)) throw new AppError(409, "The shift checklist of this truck is not approved.", undefined, "checklistBlocks");
  const check = usableCheck(driverId, truck.id);
  if (check) db.prepare("UPDATE shiftChecks SET usedAt = ? WHERE number = ?").run(now(), check.number);
  else logDecision({ driverId, result: "dutyUnchecked", actor });
}

const COLUMNS = "number, driverId, driverName, truckId, plate, items, note, state, createdAt, decidedBy, decidedAt, reason";
export const getWaitingChecks = () => db.prepare(`SELECT ${COLUMNS} FROM shiftChecks WHERE state = 'waiting' AND truckId IS NOT NULL ORDER BY number`).all().map(read);
export const getChecks = () => db.prepare(`SELECT ${COLUMNS} FROM shiftChecks ORDER BY number DESC LIMIT 200`).all().map(read);

export function decideChecklist(number, approve, reason, actor) {
  if (typeof approve !== "boolean") throw new AppError(400, "approve must be true or false.");
  const why = checkReason(reason);
  inTransaction(() => {
    const check = db.prepare("SELECT * FROM shiftChecks WHERE number = ? AND state = 'waiting'").get(Number(number) || 0);
    if (!check) throw new AppError(409, "This was already decided.", undefined, "alreadyDecided");
    const state = approve ? "approved" : "rejected";
    // Two drivers can have reported the same truck. The decision is about the truck.
    db.prepare("UPDATE shiftChecks SET state = ?, decidedBy = ?, decidedAt = ?, reason = ? WHERE truckId IS ? AND state = 'waiting'").run(state, actor, now(), why, check.truckId);
    logDecision({ driverId: check.driverId, result: state, reason: "checklist", actor, note: why });
  });
}
