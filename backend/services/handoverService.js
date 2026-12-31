// "Assign now" and "Hand over": the handler gives the pending stops of one driver to other drivers.
// Nothing else moves a stop from one driver to another. Who has a stop is read and changed in the
// same transaction, so it can never move twice.
import { db, inTransaction } from "../database/db.js";
import { AppError } from "../middleware/errorHandler.js";
import { openAlert } from "./alertService.js";
import { handTo, planHandTo, stopsOf } from "./assignmentService.js";
import { noticeAway } from "./awayService.js";
import { checkReason, logDecision } from "./decisionLog.js";
import { getDriver, setDuty } from "./fleetService.js";
import { addMessage } from "./messageService.js";
import { problemsOf } from "./problemService.js";

const ABOUT_THE_TRUCK = ["truckFull", "breakdown"]; // another truck can still collect the dustbin

// The drivers that the handler picked. All of them must be on duty.
function readReceivers(driver, driverIds) {
  if (!Array.isArray(driverIds) || driverIds.length === 0 || driverIds.some((id) => typeof id !== "string")) {
    throw new AppError(400, "driverIds must be a list with one or more drivers.", undefined, "pickDrivers");
  }
  const onDuty = db.prepare("SELECT * FROM drivers WHERE isOnline = 1 AND id <> ? ORDER BY id").all(driver.id);
  if (driverIds.some((id) => !onDuty.some((other) => other.id === id))) {
    throw new AppError(409, "Choose a driver who is on duty.", undefined, "chooseOnline");
  }
  return onDuty.filter((other) => driverIds.includes(other.id));
}

function plan(driver, { driverIds }) {
  const receivers = readReceivers(driver, driverIds);
  const reported = problemsOf(driver.id);
  const whyNot = (bin) => {
    if (bin.status !== "Collection Required") return "checked";
    return reported[bin.id] && !ABOUT_THE_TRUCK.includes(reported[bin.id].type) ? "reported" : null;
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

// Writes the log and tells the drivers who got stops.
function record(driver, takers, { actor, note }) {
  const counts = {};
  for (const [binId, driverId] of Object.entries(takers)) {
    logDecision({ binId, driverId, result: "handover", reason: "byHandler", actor, note, details: { from: driver.id, fromName: driver.name } });
    counts[driverId] = (counts[driverId] ?? 0) + 1;
  }
  for (const [driverId, n] of Object.entries(counts)) addMessage(driverId, "handoverIn", { n, name: driver.name });
}

// options: { driverIds, plan: { binId: driverId } as the handler saw it, alert: the number of the alert that
// this answers, if any }. If the driver is back, or something else would happen now, for example because the
// driver collected one, nothing moves and the handler looks again.
export function handOverNow(driverId, { reason, ...options }, actor) {
  const note = checkReason(reason);
  inTransaction(() => {
    const driver = getDriver(driverId);
    const found = plan(driver, options);
    const seen = Object.entries(options.plan ?? {});
    const isBack = options.alert !== undefined && openAlert("driverAway", driver.id)?.number !== options.alert;
    if (isBack || seen.length !== found.moves.length || seen.some(([binId, id]) => found.takers[binId] !== id)) {
      throw new AppError(409, "Something changed in the meantime. Check the new plan.", undefined, "planChanged");
    }
    if (found.moves.length === 0) throw new AppError(409, "No driver can take these stops now.", undefined, "nobodyCanTake");
    handTo(found);
    record(driver, found.takers, { actor, note });
    addMessage(driver.id, "handoverOut", { n: found.moves.length });
    if (driver.isOnline) setDuty(driver.id, false); // no new stops until they go on duty again
    noticeAway();
  });
}
