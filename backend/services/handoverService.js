// When a driver is off duty or not heard from for some minutes, the High stops go to drivers nearby.
import { db, inTransaction } from "../database/db.js";
import { distanceKm } from "../../frontend/src/services/collectionOrder.js";
import { addAlert } from "./alertService.js";
import { handTo, isSilent, stopsOf } from "./assignmentService.js";
import { logDecision } from "./decisionLog.js";
import { problemsOf } from "./problemService.js";
import { getSetting } from "./settingsService.js";

// Since when nobody can expect this driver to collect.
const awaySince = (driver) => (driver.isOnline ? driver.heartbeatAt : driver.offDutyAt) ?? driver.lastSeenAt;

export function handOver() {
  const limit = getSetting("handoverMinutes") * 60_000;
  const holders = db.prepare("SELECT * FROM drivers WHERE id IN (SELECT driverId FROM assignments)").all();
  for (const driver of holders) {
    if (Date.now() - Date.parse(awaySince(driver)) > limit) inTransaction(() => moveStops(driver));
  }
}

// While the backend was off, no driver could be heard. Everybody gets the full time again.
export const afterRestart = () => {
  const now = new Date().toISOString();
  db.prepare("UPDATE drivers SET heartbeatAt = ? WHERE isOnline = 1").run(now);
  db.prepare("UPDATE drivers SET offDutyAt = COALESCE(offDutyAt, ?) WHERE isOnline = 0").run(now);
};

function moveStops(driver) {
  const reported = problemsOf(driver.id); // the handler decides about these
  // Never a stop that is being checked, and only High ones: the others can wait for their driver.
  const bins = stopsOf(driver.id)
    .filter((bin) => bin.status === "Collection Required" && bin.priority === "High" && !reported[bin.id])
    .sort((a, b) => b.isOverdue - a.isOverdue || b.fillPercentage - a.fillPercentage);
  if (bins.length === 0) return;

  const receivers = db.prepare("SELECT * FROM drivers WHERE isOnline = 1 AND id <> ? ORDER BY id").all(driver.id).filter((other) => !isSilent(other));
  for (const bin of bins) {
    const near = receivers.filter((other) => distanceKm({ latitude: other.lat, longitude: other.lng }, bin) <= getSetting("handoverKm"));
    const receiver = handTo(near, bin);
    if (receiver) {
      logDecision({
        binId: bin.id, driverId: receiver, result: "handover", reason: driver.isOnline ? "noHeartbeat" : "offDuty", actor: "system",
        details: { from: driver.id, fromName: driver.name },
      });
    } else {
      addAlert("handoverFailed", { binId: bin.id, driverId: driver.id, since: awaySince(driver) });
    }
  }
}
