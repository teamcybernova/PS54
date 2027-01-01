// The pending stops of one driver go to other drivers: the handler does it with "Assign now" or "Hand over",
// or the backend when nobody did in time. Who has a stop is read and changed in the same transaction, so it
// can never move twice.
import { db, inTransaction } from "../database/db.js";
import { AppError } from "../middleware/errorHandler.js";
import { addAlert, changeAlert, expiredDrivers, openAlert } from "./alertService.js";
import { handTo, planHandTo, stopsOf } from "./assignmentService.js";
import { KIND, noticeAway, restartCountdown } from "./awayService.js";
import { checkReason, logDecision } from "./decisionLog.js";
import { fullestFirst } from "./dispatch.js";
import { getDriver, setDuty } from "./fleetService.js";
import { addMessage } from "./messageService.js";
import { problemsOf } from "./problemService.js";

const ABOUT_THE_TRUCK = ["truckFull", "breakdown"]; // another truck can still collect the dustbin

const othersOnDuty = (driverId) => db.prepare("SELECT * FROM drivers WHERE isOnline = 1 AND id <> ? ORDER BY id").all(driverId);

// The drivers that the handler picked. All of them must be on duty.
function readReceivers(driver, driverIds) {
  if (!Array.isArray(driverIds) || driverIds.length === 0 || driverIds.some((id) => typeof id !== "string")) {
    throw new AppError(400, "driverIds must be a list with one or more drivers.", undefined, "pickDrivers");
  }
  const onDuty = othersOnDuty(driver.id);
  if (driverIds.some((id) => !onDuty.some((other) => other.id === id))) {
    throw new AppError(409, "Choose a driver who is on duty.", undefined, "chooseOnline");
  }
  return onDuty.filter((other) => driverIds.includes(other.id));
}

// Every pending stop, whatever its priority. stuck: the ones that stay, the fullest first, each with the reason.
function plan(driver, receivers, options) {
  const reported = problemsOf(driver.id);
  const whyNot = (bin) => {
    if (bin.status !== "Collection Required") return "checked";
    return reported[bin.id] && !ABOUT_THE_TRUCK.includes(reported[bin.id].type) ? "reported" : null;
  };
  const stops = stopsOf(driver.id);
  const found = planHandTo(receivers, stops.filter((bin) => !whyNot(bin)), options);
  return {
    ...found,
    moves: stops.filter((bin) => found.takers[bin.id]).map(({ id }) => ({ binId: id, driverId: found.takers[id] })),
    stuck: stops.filter((bin) => !found.takers[bin.id]).sort(fullestFirst)
      .map((bin) => ({ binId: bin.id, ...(found.left[bin.id] ?? { reason: whyNot(bin) }) })),
  };
}

// What would happen. Changes nothing.
export function previewHandover(driverId, { driverIds }) {
  const driver = getDriver(driverId);
  const { moves, stuck, loads } = plan(driver, readReceivers(driver, driverIds));
  return { moves, stuck, loads };
}

// Writes the log and tells the drivers who got stops.
function record(driver, takers, { reason, actor, note }) {
  const counts = {};
  for (const [binId, driverId] of Object.entries(takers)) {
    logDecision({ binId, driverId, result: "handover", reason, actor, note, details: { from: driver.id, fromName: driver.name } });
    counts[driverId] = (counts[driverId] ?? 0) + 1;
  }
  for (const [driverId, n] of Object.entries(counts)) addMessage(driverId, "handoverIn", { n, name: driver.name });
  addMessage(driver.id, "handoverOut", { n: Object.keys(takers).length });
}

// options: { driverIds, plan: { binId: driverId } as the handler saw it, alert: the number of the alert that
// this answers, if any }. If the driver is back, or something else would happen now, for example because the
// driver collected one, nothing moves and the handler looks again.
export function handOverNow(driverId, { reason, ...options }, actor) {
  const note = checkReason(reason);
  inTransaction(() => {
    const driver = getDriver(driverId);
    const found = plan(driver, readReceivers(driver, options.driverIds));
    const seen = Object.entries(options.plan ?? {});
    const isBack = options.alert !== undefined && openAlert(KIND, driver.id)?.number !== options.alert;
    if (isBack || seen.length !== found.moves.length || seen.some(([binId, id]) => found.takers[binId] !== id)) {
      throw new AppError(409, "Something changed in the meantime. Check the new plan.", undefined, "planChanged");
    }
    if (found.moves.length === 0) throw new AppError(409, "No driver can take these stops now.", undefined, "nobodyCanTake");
    handTo(found);
    record(driver, found.takers, { reason: "byHandler", actor, note });
    if (driver.isOnline) setDuty(driver.id, false); // no new stops until they go on duty again
    noticeAway();
    restartCountdown(driver.id);
  });
}

// ---- Automatic ----

// Called by the clock. What nobody can take now is tried again each time, until somebody can.
export function assignExpired() {
  for (const driverId of expiredDrivers(KIND)) inTransaction(() => assignFor(getDriver(driverId)));
}

function assignFor(driver) {
  const { number, details } = openAlert(KIND, driver.id);
  const found = plan(driver, othersOnDuty(driver.id), { together: true });
  if (found.moves.length > 0) {
    handTo(found);
    record(driver, found.takers, { reason: "auto", actor: "system" });
    // For a handler who was not there: who got how much.
    const loads = Object.fromEntries(Object.entries(found.loads).filter(([, load]) => load.stops > 0));
    addAlert("autoAssigned", { driverId: driver.id, details: { loads } });
  }
  const known = (details.left ?? []).map(({ binId, reason }) => `${binId} ${reason}`);
  for (const { binId, reason } of found.stuck) {
    if (!known.includes(`${binId} ${reason}`)) logDecision({ binId, driverId: driver.id, result: "notMoved", reason, actor: "system" });
  }
  changeAlert(number, { ...details, left: found.stuck });
  noticeAway();
}
