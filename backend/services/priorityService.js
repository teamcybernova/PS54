// THE PRIORITY LOGIC. This is the only place priority is ever calculated.
import { PRIORITY_THRESHOLDS } from "../config.js";

export function calculatePriority(fillPercentage) {
  if (fillPercentage <= PRIORITY_THRESHOLDS.lowMax) return "Low";
  if (fillPercentage <= PRIORITY_THRESHOLDS.mediumMax) return "Medium";
  return "High";
}
