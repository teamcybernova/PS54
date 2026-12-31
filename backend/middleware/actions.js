// Actions from a phone with a poor connection. The phone gives each action an ID, saves it with its
// time and sends it again until there is an answer, so the same action can arrive twice.
import { db } from "../database/db.js";
import { ACTION_LATE_SECONDS, ACTION_MAX_HOURS } from "../config.js";
import { AppError } from "./errorHandler.js";

const isUuid = (text) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(text);

// Sets req.actionAt (when the button was pressed) and req.isLate (it was sent later).
export function readAction(req, res, next) {
  const { actionId, at } = req.body ?? {};
  const age = Date.now() - Date.parse(at);
  const isBelievable = age >= 0 && age <= ACTION_MAX_HOURS * 3_600_000;
  req.actionAt = isBelievable ? new Date(Date.parse(at)).toISOString() : new Date().toISOString();
  req.isLate = isBelievable && age > ACTION_LATE_SECONDS * 1000;
  if (actionId === undefined) return next();
  if (typeof actionId !== "string" || !isUuid(actionId)) throw new AppError(400, "actionId must be a UUID.");

  const { driverId } = req.user;
  const saved = db.prepare("SELECT code, answer FROM syncedActions WHERE id = ? AND driverId = ?").get(actionId, driverId);
  if (saved) return res.status(saved.code).json(JSON.parse(saved.answer));

  // Remember the answer of an action that worked.
  const send = res.json.bind(res);
  res.json = (answer) => {
    if (res.statusCode < 400) {
      db.prepare("INSERT OR IGNORE INTO syncedActions (id, driverId, code, answer, at) VALUES (?, ?, ?, ?, ?)")
        .run(actionId, driverId, res.statusCode, JSON.stringify(answer), new Date().toISOString());
    }
    return send(answer);
  };
  next();
}

// Times on duty are needed as long as a saved action can still arrive.
export function removeOldActions() {
  const limit = new Date(Date.now() - 2 * ACTION_MAX_HOURS * 3_600_000).toISOString();
  db.prepare("DELETE FROM syncedActions WHERE at < ?").run(limit);
  db.prepare("DELETE FROM dutyPeriods WHERE endedAt < ?").run(limit);
}
