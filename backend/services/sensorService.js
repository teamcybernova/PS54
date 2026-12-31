// SIMULATED SENSORS. Stands in for a fill-level sensor inside every dustbin:
// it sends new readings on a timer, with nobody pressing anything.
// A simulated truck also empties waiting bins that no driver has. The system is never told
// about that pickup: it notices it from the sensor's sudden drop to 0%.
import { simulateAll, getAllBins, updateBin } from "./binService.js";
import { ownerOf } from "./assignmentService.js";
import { inTransaction } from "../database/db.js";
import { SENSOR_INTERVAL_MS, SENSOR_MAX_RISE, TRUCK_BINS_PER_UPDATE } from "../config.js";

let nextUpdateAt = null;

// How long until the next readings arrive (null if the sensors are not running).
export const msToNextUpdate = () => (nextUpdateAt === null ? null : Math.max(0, nextUpdateAt - Date.now()));

// One update: every sensor reports, and the driver's pickups are detected.
// Both happen together, so the screen changes once with no waiting in between.
export function runSensorUpdate() {
  inTransaction(() => {
    // Chosen before the new readings, so these are bins already seen waiting.
    const pickups = getAllBins({ status: "Collection Required" })
      .filter((bin) => !ownerOf(bin.id)) // only the real driver may collect a locked bin
      .sort((a, b) => b.fillPercentage - a.fillPercentage)
      .slice(0, TRUCK_BINS_PER_UPDATE);
    simulateAll(0, SENSOR_MAX_RISE);
    for (const bin of pickups) if (!ownerOf(bin.id)) updateBin(bin.id, { fillPercentage: 0 });
  });
}

export function startSensors() {
  nextUpdateAt = Date.now() + SENSOR_INTERVAL_MS;
  setInterval(() => {
    nextUpdateAt = Date.now() + SENSOR_INTERVAL_MS;
    try {
      runSensorUpdate();
    } catch (error) {
      console.error("Sensor reading failed:", error.message); // try again next time
    }
  }, SENSOR_INTERVAL_MS);
}
