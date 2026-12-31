// "I can't continue": the driver goes off duty at once, and the handler gets an urgent message.
// If the handler does nothing, the High stops move by themselves after a while (handoverService.js).
import { db, inTransaction } from "../database/db.js";
import { AppError } from "../middleware/errorHandler.js";
import { addAlert, closeAlerts } from "./alertService.js";
import { logDecision } from "./decisionLog.js";
import { getDriver, savePosition, setDuty } from "./fleetService.js";
import { tellHandlersToHelp } from "./smsService.js";

export const STOP_REASONS = ["breakdown", "accident", "health", "other"];

export function cantContinue(driverId, { type, point, actionAt, isLate }, actor) {
  if (!STOP_REASONS.includes(type)) throw new AppError(400, `type must be one of: ${STOP_REASONS.join(", ")}.`);
  return inTransaction(() => {
    // It was sent late, and the driver has gone on duty again since then.
    if (isLate && db.prepare("SELECT 1 FROM dutyPeriods WHERE driverId = ? AND startedAt > ?").get(driverId, actionAt)) return { tooLate: true };
    if (point && !isLate) savePosition(driverId, point);
    const { isOnline } = getDriver(driverId);
    setDuty(driverId, false);
    // The time to the automatic handover starts when the button was pressed.
    if (isOnline) db.prepare("UPDATE drivers SET offDutyAt = ? WHERE id = ?").run(actionAt, driverId);
    closeAlerts("cantContinue", driverId); // only the newest reason counts
    addAlert("cantContinue", { driverId, details: { type } });
    logDecision({ driverId, result: "cantContinue", reason: type, actor });
    tellHandlersToHelp(getDriver(driverId), type);
    return { tooLate: false };
  });
}
