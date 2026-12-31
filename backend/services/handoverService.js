// Stops go from one driver to others: by itself when a driver is off duty or not heard from for some
// minutes, or because the handler pressed "Hand over". Both read who has a stop now and move it in the
// same transaction, so a stop can never move twice.
import { db, inTransaction } from "../database/db.js";
import { HEARTBEAT_LATE_SECONDS } from "../config.js";
import { AppError } from "../middleware/errorHandler.js";
import { distanceKm } from "../../frontend/src/services/collectionOrder.js";
import { addAlert, closeAlerts } from "./alertService.js";
import { handTo, isSilent, planHandTo, stopsOf } from "./assignmentService.js";
import { checkReason, logDecision } from "./decisionLog.js";
import { getDriver, setDuty } from "./fleetService.js";
import { addMessage } from "./messageService.js";
import { problemsOf } from "./problemService.js";
import { getSetting } from "./settingsService.js";

// Since when nobody can expect this driver to collect.
const awaySince = (driver) => (driver.isOnline ? driver.heartbeatAt : driver.offDutyAt) ?? driver.lastSeenAt;
const waitMs = () => getSetting("handoverMinutes") * 60_000;
const othersOnDuty = (driverId) => db.prepare("SELECT * FROM drivers WHERE isOnline = 1 AND id <> ? ORDER BY id").all(driverId);

// ---- By itself ----

export function handOver() {
  const holders = db.prepare("SELECT * FROM drivers WHERE id IN (SELECT driverId FROM assignments)").all();
  for (const driver of holders) {
    if (Date.now() - Date.parse(awaySince(driver)) > waitMs()) inTransaction(() => moveStops(driver));
  }
}

// While the backend was off, no driver could be heard. Everybody gets the full time again.
export const afterRestart = () => {
  const now = new Date().toISOString();
  db.prepare("UPDATE drivers SET heartbeatAt = ? WHERE isOnline = 1").run(now);
  db.prepare("UPDATE drivers SET offDutyAt = COALESCE(offDutyAt, ?) WHERE isOnline = 0").run(now);
};

// Never a stop that is being checked, and only High ones: the others can wait for their driver.
// The handler decides about the reported ones.
function urgentStops(driverId) {
  const reported = problemsOf(driverId);
  return stopsOf(driverId).filter((bin) => bin.status === "Collection Required" && bin.priority === "High" && !reported[bin.id]);
}

// How long until the stops of this driver move by themselves, 0 if that is being tried now, or null.
export function msToHandover(driver) {
  const awayMs = Date.now() - Date.parse(awaySince(driver));
  if (driver.isOnline && awayMs < HEARTBEAT_LATE_SECONDS * 1000) return null;
  return urgentStops(driver.id).length > 0 ? Math.max(0, waitMs() - awayMs) : null;
}

function moveStops(driver) {
  const bins = urgentStops(driver.id).sort((a, b) => b.isOverdue - a.isOverdue || b.fillPercentage - a.fillPercentage);
  if (bins.length === 0) return;

  const receivers = othersOnDuty(driver.id).filter((other) => !isSilent(other));
  const moved = {};
  for (const bin of bins) {
    const near = receivers.filter((other) => distanceKm({ latitude: other.lat, longitude: other.lng }, bin) <= getSetting("handoverKm"));
    const plan = planHandTo(near, [bin]);
    if (plan.takers[bin.id]) {
      handTo(plan);
      moved[bin.id] = plan.takers[bin.id];
    } else {
      addAlert("handoverFailed", { binId: bin.id, driverId: driver.id, since: awaySince(driver) });
    }
  }
  record(driver, moved, { reason: driver.isOnline ? "noHeartbeat" : "offDuty", actor: "system" });
}

// Writes the log and tells the drivers who got stops.
function record(driver, takers, { reason, actor, note }) {
  const counts = {};
  for (const [binId, driverId] of Object.entries(takers)) {
    logDecision({ binId, driverId, result: "handover", reason, actor, note, details: { from: driver.id, fromName: driver.name } });
    counts[driverId] = (counts[driverId] ?? 0) + 1;
  }
  for (const [driverId, n] of Object.entries(counts)) addMessage(driverId, "handoverIn", { n, name: driver.name });
}

// ---- "Hand over" ----

const ABOUT_THE_TRUCK = ["truckFull", "breakdown"]; // another truck can still collect the dustbin

// scope: "high" or "all". receiverId: one driver, or nothing for the best ones.
function plan(driver, { scope = "high", driverId: receiverId }) {
  if (!["high", "all"].includes(scope)) throw new AppError(400, "scope must be high or all.");
  const others = othersOnDuty(driver.id);
  const receivers = receiverId ? others.filter((other) => other.id === receiverId) : others;
  if (receiverId && receivers.length === 0) throw new AppError(409, "Choose a driver who is on duty.", undefined, "chooseOnline");

  const reported = problemsOf(driver.id);
  const whyNot = (bin) => {
    if (bin.status !== "Collection Required") return "checked";
    if (reported[bin.id] && !ABOUT_THE_TRUCK.includes(reported[bin.id].type)) return "reported";
    return scope === "high" && bin.priority !== "High" ? "notHigh" : null;
  };
  const stops = stopsOf(driver.id);
  const found = planHandTo(receivers, stops.filter((bin) => !whyNot(bin)));
  return {
    ...found,
    moves: stops.filter((bin) => found.takers[bin.id]).map(({ id }) => ({ binId: id, driverId: found.takers[id] })),
    stuck: stops.filter((bin) => !found.takers[bin.id]).map((bin) => ({ binId: bin.id, reason: whyNot(bin) ?? found.reasons[bin.id].reason })),
  };
}

// What would happen. Changes nothing.
export function previewHandover(driverId, options) {
  const { moves, stuck } = plan(getDriver(driverId), options);
  return { moves, stuck };
}

// options.plan: { binId: driverId } as the handler saw it. If that is no longer what would happen, for
// example because the timer or the driver was faster, nothing moves and the handler looks again.
export function handOverNow(driverId, { reason, ...options }, actor) {
  const note = checkReason(reason);
  inTransaction(() => {
    const driver = getDriver(driverId);
    const found = plan(driver, options);
    const seen = Object.entries(options.plan ?? {});
    if (seen.length !== found.moves.length || seen.some(([binId, id]) => found.takers[binId] !== id)) {
      throw new AppError(409, "Something changed in the meantime. Check the new plan.", undefined, "planChanged");
    }
    if (found.moves.length === 0) throw new AppError(409, "No driver can take these stops now.", undefined, "nobodyCanTake");
    handTo(found);
    record(driver, found.takers, { reason: "byHandler", actor, note });
    closeAlerts("cantContinue", driver.id);
    addMessage(driver.id, "handoverOut", { n: found.moves.length });
    if (!driver.isOnline) return;
    setDuty(driver.id, false); // no new stops until they go on duty again
    // For the stops that nobody could take, the time to the automatic handover goes on.
    db.prepare("UPDATE drivers SET offDutyAt = ? WHERE id = ?").run(awaySince(driver), driver.id);
  });
}
