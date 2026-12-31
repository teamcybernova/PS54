// The short codes that the backend sends for a decision, in the chosen language.
import { t } from "../i18n/index.js";

const REASONS = {
  noGps: "reasonNoGps", farAway: "reasonFar", smallDrop: "reasonSmallDrop", timeout: "reasonTimeout",
  sensorOffline: "reasonOffline", stillFull: "reasonStillFull",
  blocked: "problem_blocked", damaged: "problem_damaged", truckFull: "problem_truckFull", breakdown: "problem_breakdown",
  offDuty: "reasonOffDuty", noHeartbeat: "reasonSilent",
  partly: "reasonPartly", "citizen-overflow": "report_overflow", "citizen-damage": "report_damage",
};
export const reasonText = ({ reason, state, result, distanceM }) =>
  REASONS[reason] ? t(REASONS[reason], { x: distanceM }) : [state, result].includes("partly") ? t("reasonPartly") : "";

const RESULTS = {
  verified: "resVerified", partly: "partly", rejected: "resRejected", approved: "resApproved", released: "resReleased",
  cancelled: "resCancelled", review: "resReview", unloaded: "resUnloaded",
  handover: "resHandover", "problem-keep": "do_keep", "problem-release": "do_release", "problem-hold": "do_hold",
  "problem-full": "do_full", "problem-releaseAll": "do_releaseAll",
  overdue: "overdue", "report-collect": "do_collect", "report-done": "do_done",
};
export const resultText = (result, reason) =>
  reason === "byHandler" ? t("handOver") : RESULTS[result] ? t(RESULTS[result]) : result;

// Why a dustbin waits without a driver.
const WAITING = {
  noDriver: "whyNoDriver", nextTrip: "whyNextTrip", tooBig: "whyTooBig", stopLimit: "whyStops", shiftLimit: "whyShift",
  released: "whyReleased", noVolume: "whyVolume", badPlace: "whyPlace",
  onHold: "onHold", silent: "whySilent",
};
export const waitingText = ({ reason, trip }, driverName) =>
  reason === "nextTrip" && driverName ? t("whyPlanned", { name: driverName, n: trip }) : t(WAITING[reason] ?? "whyNoDriver");
