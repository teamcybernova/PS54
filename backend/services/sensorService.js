// SIMULATED SENSORS. Stands in for a fill-level sensor inside every dustbin:
// it sends new readings on a timer, with nobody pressing anything.
// While no driver is on duty, a simulated truck empties waiting bins. The system is never told
// about that pickup: it notices it from the sensor's sudden drop to 0%.
import { simulateAll, getAllBins, isReal, updateBin } from "./binService.js";
import { ownerOf } from "./assignmentService.js";
import { trucksFor } from "./loadService.js";
import { isHeld } from "./flagService.js";
import { db, inTransaction } from "../database/db.js";
import { AppError } from "../middleware/errorHandler.js";
import {
  DEFAULT_SENSOR_MINUTES, SENSOR_MINUTES_MIN, SENSOR_MINUTES_MAX, SENSOR_MAX_RISE, TRUCK_BINS_PER_UPDATE,
} from "../config.js";

let timer = null;
let nextUpdateAt = null;

// How long until the next readings arrive (null if the sensors are not running).
export const msToNextUpdate = () => (nextUpdateAt === null ? null : Math.max(0, nextUpdateAt - Date.now()));

// One update: every sensor reports, and the driver's pickups are detected.
// Both happen together, so the screen changes once with no waiting in between.
export function runSensorUpdate() {
  inTransaction(() => {
    // Chosen before the new readings, so these are bins already seen waiting.
    const nobody = !db.prepare("SELECT 1 FROM drivers WHERE isOnline = 1").get();
    const pickups = !nobody ? [] : getAllBins({ status: "Collection Required" })
      .filter((bin) => !ownerOf(bin.id) && !isReal(bin.id) && !bin.onHold && !isHeld(bin.id) && trucksFor(bin.wasteType).length > 0) // a locked bin is for its driver, and a real bin is never simulated
      .sort((a, b) => b.fillPercentage - a.fillPercentage)
      .slice(0, TRUCK_BINS_PER_UPDATE);
    simulateAll(0, SENSOR_MAX_RISE, "simulated");
    for (const bin of pickups) if (!ownerOf(bin.id)) updateBin(bin.id, { fillPercentage: 0 }, { source: "simulated" });
  });
}

export function getSensorMinutes() {
  const saved = db.prepare("SELECT value FROM settings WHERE name = 'sensorMinutes'").get();
  return saved ? Number(saved.value) : DEFAULT_SENSOR_MINUTES;
}

// Saves the new time and starts counting again from now, without a restart of the backend.
export function setSensorMinutes(minutes) {
  if (!Number.isInteger(minutes) || minutes < SENSOR_MINUTES_MIN || minutes > SENSOR_MINUTES_MAX) {
    throw new AppError(400, `Enter a whole number from ${SENSOR_MINUTES_MIN} to ${SENSOR_MINUTES_MAX}.`, undefined, "badMinutes");
  }
  db.prepare("INSERT INTO settings (name, value) VALUES ('sensorMinutes', ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value")
    .run(String(minutes));
  if (timer) startSensors();
}

// Starts the timer, or starts it again with the newest setting.
export function startSensors() {
  stopSensors();
  const wait = getSensorMinutes() * 60_000;
  nextUpdateAt = Date.now() + wait;
  timer = setInterval(() => {
    nextUpdateAt = Date.now() + wait;
    try {
      runSensorUpdate();
    } catch (error) {
      console.error("Sensor reading failed:", error.message); // try again next time
    }
  }, wait);
}

export function stopSensors() {
  clearInterval(timer);
  timer = null;
  nextUpdateAt = null;
}
