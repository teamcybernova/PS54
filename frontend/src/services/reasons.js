// The short codes that the backend sends for a decision, in the chosen language.
import { t } from "../i18n/index.js";

const REASONS = {
  noGps: "reasonNoGps", farAway: "reasonFar", smallDrop: "reasonSmallDrop", timeout: "reasonTimeout",
  sensorOffline: "reasonOffline", stillFull: "reasonStillFull",
  blocked: "problem_blocked", damaged: "problem_damaged", truckFull: "problem_truckFull", breakdown: "problem_breakdown",
  offDuty: "reasonOffDuty", noHeartbeat: "reasonSilent",
  fullAfter: "fullAfter", saidWrong: "flagWrong", "flag-jump": "suspect", "flag-fast": "flag_fast", "flag-cleaning": "flag_cleaning",
  partly: "reasonPartly", "citizen-overflow": "report_overflow", "citizen-damage": "report_damage", checklist: "checklist",
};
// What looks wrong with the readings of a dustbin.
export const flagText = (kind) => t(REASONS[`flag-${kind}`]);
// Why a driver cannot continue.
export const stopReason = (type) => t(type === "breakdown" ? "problem_breakdown" : `stop_${type}`);
// Why a driver is away. type and note: what the driver said, if anything.
export const awayReason = ({ cause, type, note }) => (type ? stopReason(type) + (note ? `: ${note}` : "") : t(cause === "connectionLost" ? "connectionLost" : "dutyOff"));

export const reasonText = ({ reason, state, result, distanceM }) =>
  result === "cantContinue" ? stopReason(reason) : result === "driverAway" ? awayReason(["offDuty", "connectionLost"].includes(reason) ? { cause: reason } : { type: reason })
    : result === "notMoved" ? leftReason(reason) : REASONS[reason] ? t(REASONS[reason], { x: distanceM }) : [state, result].includes("partly") ? t("reasonPartly") : "";

const RESULTS = {
  verified: "resVerified", partly: "partly", rejected: "resRejected", approved: "resApproved", released: "resReleased",
  cancelled: "resCancelled", cantContinue: "cantContinue", driverAway: "driverOffline", review: "resReview", unloaded: "resUnloaded",
  handover: "resHandover", "problem-keep": "do_keep", "problem-release": "do_release", "problem-hold": "do_hold",
  "problem-full": "do_full", "problem-releaseAll": "do_releaseAll",
  "flag-jump": "suspect", "flag-fast": "flag_fast", "flag-cleaning": "flag_cleaning", "flag-confirmed": "flagConfirmed", "flag-normal": "flagNormal",
  "flag-right": "flagRight", "flag-wrong": "flagWrong", "flag-cleaned": "flagCleaned", "flag-checked": "checked",
  dutyUnchecked: "dutyUnchecked", overdue: "overdue", "report-collect": "do_collect", "report-done": "do_done", "report-review": "ticket_inReview", "report-rejected": "ticket_rejected",
};
export const resultText = (result, reason, name) =>
  reason === "byHandler" ? t("handOver") : reason === "auto" ? t("autoAssigned") : result === "notMoved" ? t("staysWith", { name }) : RESULTS[result] ? t(RESULTS[result]) : result;

// Why a dustbin waits without a driver.
const WAITING = {
  noDriver: "whyNoDriver", nextTrip: "whyNextTrip", tooBig: "whyTooBig", stopLimit: "whyStops", shiftLimit: "whyShift",
  released: "whyReleased", noVolume: "whyVolume", badPlace: "whyPlace",
  onHold: "onHold", silent: "whySilent", suspect: "notSent",
};
// Why this dustbin still waits, from the fleet that the backend sends.
export function whyWaiting(fleet, binId) {
  const why = fleet.waiting.find((item) => item.binId === binId) ?? { reason: "noDriver" };
  return waitingText(why, fleet.drivers.find((driver) => driver.id === why.driverId)?.name);
}
// wasteType, plates: the type of this dustbin, and the trucks of the fleet that accept it.
function whyTypeText({ wasteType, plates }) {
  if (!wasteType) return t("wrongType");
  return plates.length === 0 ? t("whyTypeNone") : `${t("whyType", { x: t(`waste_${wasteType}`) })} ${t("whyTypeTrucks", { x: plates.join(", ") })}`;
}
export const waitingText = ({ reason, trip, ...more }, driverName) =>
  reason === "wasteType" ? whyTypeText(more) :
  reason === "nextTrip" && driverName ? t("whyPlanned", { name: driverName, n: trip }) : t(WAITING[reason] ?? "whyNoDriver");

// Why a dustbin stays with a driver who is away.
const STAYS = { checked: "beingChecked", reported: "whyReported" };
const leftReason = (reason) => (STAYS[reason] ? t(STAYS[reason]) : waitingText({ reason }));

// The same with one line for each driver who was asked: what is in the way, and how much is missing.
const IN_THE_WAY = { nextTrip: "loadLimit", tooBig: "loadLimit", stopLimit: "stopLimit", shiftLimit: "shiftLimit", silent: "silent", noVolume: "whyVolume", wasteType: "wrongType" };
export function leftLines({ reason, drivers = [] }, nameOf) {
  if (drivers.length === 0) return [leftReason(reason)];
  return drivers.map(({ driverId, reason: own, needL, freeL, missingMin }) => {
    const missing = needL !== undefined ? ` ${t("litres", { x: needL })} · ${t("freeSpace", { x: t("litres", { x: freeL }) })}` : missingMin ? ` (+${t("minutes", { x: missingMin })})` : "";
    return `${nameOf(driverId)}: ${t(IN_THE_WAY[own] ?? "whyNoDriver")}${missing}`;
  });
}
