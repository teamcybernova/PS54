// A driver with dustbins to collect who is off duty, cannot continue or is not heard from.
// The handler gets one alert for each incident. It stays open until the driver is back or somebody
// else has the dustbins. Nothing moves by itself: the handler assigns them (handoverService.js).
import { db, inTransaction } from "../database/db.js";
import { AppError } from "../middleware/errorHandler.js";
import { addAlert, changeAlert, closeAlerts, openAlert } from "./alertService.js";
import { assignWaitingBins, isSilent, stopsOf } from "./assignmentService.js";
import { logDecision } from "./decisionLog.js";
import { getDriver, savePosition, setDuty } from "./fleetService.js";
import { tellHandlersAway } from "./smsService.js";

const KIND = "driverAway";
export const STOP_REASONS = ["breakdown", "accident", "health", "other"];

// Not collected yet. The dustbins that are being checked are not counted.
const pendingOf = (driverId) => stopsOf(driverId).filter((bin) => bin.status === "Collection Required").length;

// details: { cause: "offDuty", "connectionLost" or "cantContinue", type: why they cannot continue }
function raise(driver, details, actor) {
  const { cause, type } = details;
  const open = openAlert(KIND, driver.id);
  if (open) changeAlert(open.number, details);
  else addAlert(KIND, { driverId: driver.id, details });
  logDecision({ driverId: driver.id, result: type ? "cantContinue" : KIND, reason: type ?? cause, actor });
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
      if (!open && isAway && pending > 0) raise(driver, { cause: driver.isOnline ? "connectionLost" : "offDuty" }, "system");
    }
  });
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

// "I can't continue": the driver goes off duty, and the handler is told at once.
export function cantContinue(driverId, { type, point, actionAt, isLate }, actor) {
  if (!STOP_REASONS.includes(type)) throw new AppError(400, `type must be one of: ${STOP_REASONS.join(", ")}.`);
  return inTransaction(() => {
    // It was sent late, and the driver has gone on duty again since then.
    if (isLate && db.prepare("SELECT 1 FROM dutyPeriods WHERE driverId = ? AND startedAt > ?").get(driverId, actionAt)) return { tooLate: true };
    if (point && !isLate) savePosition(driverId, point);
    const noBins = pendingOf(driverId) === 0;
    raise(getDriver(driverId), { cause: "cantContinue", type, ...(noBins && { noBins }) }, actor);
    setDuty(driverId, false);
    return { tooLate: false };
  });
}
