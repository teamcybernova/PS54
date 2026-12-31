// The short codes that the backend sends for a decision, in the chosen language.
import { t } from "../i18n/index.js";

const REASONS = {
  noGps: "reasonNoGps", farAway: "reasonFar", smallDrop: "reasonSmallDrop", timeout: "reasonTimeout",
  sensorOffline: "reasonOffline", stillFull: "reasonStillFull",
};
export const reasonText = ({ reason, state, result, distanceM }) =>
  REASONS[reason] ? t(REASONS[reason], { x: distanceM }) : [state, result].includes("partly") ? t("reasonPartly") : "";

const RESULTS = {
  verified: "resVerified", partly: "partly", rejected: "resRejected", approved: "resApproved", released: "resReleased",
  cancelled: "resCancelled", review: "resReview",
};
export const resultText = (result) => (RESULTS[result] ? t(RESULTS[result]) : result);
