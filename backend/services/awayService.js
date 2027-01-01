// A driver with dustbins to collect who is off duty, cannot continue or is not heard from.
// The handler gets one alert for each incident. It stays open until the driver is back or somebody
// else has the dustbins. Its deadline is saved with it: then the dustbins are assigned automatically
// (handoverService.js), also when no browser is open or the backend was restarted in between.
import { db, inTransaction } from "../database/db.js";
import { AUTO_ASSIGN_SECONDS } from "../config.js";
import { AppError } from "../middleware/errorHandler.js";
import { addAlert, changeAlert, closeAlerts, openAlert, setDeadline } from "./alertService.js";
import { assignWaitingBins, isSilent, stopsOf } from "./assignmentService.js";
import { skipChecklist, useChecklist } from "./checklistService.js";
import { checkReason, logDecision } from "./decisionLog.js";
import { getDriver, savePosition, setDuty } from "./fleetService.js";
import { tellHandlersAway } from "./smsService.js";

export const KIND = "driverAway";
export const OFF_REASONS = ["breakdown", "accident", "health", "fuel", "shiftEnded", "other"];

// Why a driver stops. "other" needs a note.
function readWhy({ type, note }) {
  if (!OFF_REASONS.includes(type)) throw new AppError(400, `type must be one of: ${OFF_REASONS.join(", ")}.`);
  return type === "other" ? { type, note: checkReason(note) } : { type };
}

const newDeadline = () => new Date(Date.now() + AUTO_ASSIGN_SECONDS * 1000).toISOString();

// Not collected yet. The dustbins that are being checked are not counted.
const pendingOf = (driverId) => stopsOf(driverId).filter((bin) => bin.status === "Collection Required").length;

const logAway = (driver, { cause, type, note }, actor) =>
  logDecision({ driverId: driver.id, result: cause === "cantContinue" ? cause : KIND, reason: type ?? cause, actor, note });

// details: { cause: "offDuty", "connectionLost" or "cantContinue", type, note: what the driver said, if anything }
function raise(driver, details, actor) {
  const open = openAlert(KIND, driver.id);
  if (open) changeAlert(open.number, details);
  else addAlert(KIND, { driverId: driver.id, details, assignAt: pendingOf(driver.id) > 0 ? newDeadline() : null });
  logAway(driver, details, actor);
  if (!open) tellHandlersAway(driver, pendingOf(driver.id), details);
}

// Opens and closes the alerts, so that they say what is true now. Called after every change and by the clock.
export function noticeAway() {
  inTransaction(() => {
    for (const driver of db.prepare("SELECT * FROM drivers").all()) {
      const open = openAlert(KIND, driver.id);
      const isAway = !driver.isOnline || isSilent(driver);
      const pending = pendingOf(driver.id);
      // Without dustbins from the start: a driver who needs help. The handler closes that one.
      if (open && (!isAway || (pending === 0 && !open.details.noBins))) closeAlerts(KIND, driver.id);
      // An alert of an older version, or dustbins that became pending only now.
      else if (open && Boolean(open.assignAt) !== pending > 0) setDeadline(open.number, pending > 0 ? newDeadline() : null);
      if (!open && isAway && pending > 0) raise(driver, { cause: driver.isOnline ? "connectionLost" : "offDuty" }, "system");
    }
  });
}

// The handler assigned something: that ends the countdown. If dustbins are left, they get the full time.
export function restartCountdown(driverId) {
  const open = openAlert(KIND, driverId);
  if (!open) return;
  const { left, ...details } = open.details;
  changeAlert(open.number, details);
  setDeadline(open.number, newDeadline());
}

// Every call of the driver's app. A driver who was silent is back, and can get new stops again.
export function heartbeat(driverId) {
  inTransaction(() => {
    const wasSilent = isSilent(db.prepare("SELECT * FROM drivers WHERE id = ?").get(driverId));
    db.prepare("UPDATE drivers SET heartbeatAt = ? WHERE id = ?").run(new Date().toISOString(), driverId);
    if (!wasSilent) return;
    assignWaitingBins();
    noticeAway();
  });
}

// While the backend was off, no driver could be heard. They get the full time again, except those with
// an open alert: otherwise the same incident would be told twice.
export const afterRestart = () =>
  db.prepare("UPDATE drivers SET heartbeatAt = ? WHERE isOnline = 1 AND id NOT IN (SELECT driverId FROM alerts WHERE kind = ? AND seenAt IS NULL)")
    .run(new Date().toISOString(), KIND);

// The driver's own duty switch. Whoever switches it off says why.
export function setMyDuty(driverId, { isOnline, point, ...why }, actor) {
  return inTransaction(() => {
    const driver = getDriver(driverId);
    if (isOnline === false && driver.isOnline) {
      const details = { cause: "offDuty", ...readWhy(why) };
      if (pendingOf(driverId) > 0) raise(driver, details, actor);
      else logAway(driver, details, actor);
    }
    if (isOnline === true && !driver.isOnline) useChecklist(driverId);
    return setDuty(driverId, isOnline, point);
  });
}

// The handler switches a driver on or off.
export const setDutyOf = (driverId, isOnline, actor) =>
  inTransaction(() => {
    if (isOnline === true && !getDriver(driverId).isOnline) skipChecklist(driverId, actor);
    return setDuty(driverId, isOnline);
  });

// "I can't continue": the driver goes off duty, and the handler is told at once, also without dustbins.
export function cantContinue(driverId, { point, actionAt, isLate, ...why }, actor) {
  const reason = readWhy(why);
  return inTransaction(() => {
    // It was sent late, and the driver has gone on duty again since then.
    if (isLate && db.prepare("SELECT 1 FROM dutyPeriods WHERE driverId = ? AND startedAt > ?").get(driverId, actionAt)) return { tooLate: true };
    if (point && !isLate) savePosition(driverId, point);
    const noBins = pendingOf(driverId) === 0;
    raise(getDriver(driverId), { cause: "cantContinue", ...reason, ...(noBins && { noBins }) }, actor);
    setDuty(driverId, false);
    return { tooLate: false };
  });
}
