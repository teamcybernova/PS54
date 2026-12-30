// The last place each browser shared. Only the latest position is kept, never a history.
import { db } from "../database/db.js";
import { LOCATION_KEEP_HOURS } from "../config.js";
import { AppError } from "../middleware/errorHandler.js";

export const removeOldLocations = () =>
  db.prepare("DELETE FROM locations WHERE updatedAt < ?")
    .run(new Date(Date.now() - LOCATION_KEEP_HOURS * 3_600_000).toISOString());

export function saveLocation(deviceId, { latitude, longitude, accuracy = null }) {
  removeOldLocations();
  db.prepare(
    `INSERT INTO locations (deviceId, latitude, longitude, accuracy, updatedAt) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (deviceId) DO UPDATE SET latitude = excluded.latitude, longitude = excluded.longitude,
       accuracy = excluded.accuracy, updatedAt = excluded.updatedAt`
  ).run(deviceId, latitude, longitude, accuracy, new Date().toISOString());
  return getLocation(deviceId);
}

export function getLocation(deviceId) {
  removeOldLocations();
  const found = db.prepare("SELECT latitude, longitude, accuracy, updatedAt FROM locations WHERE deviceId = ?").get(deviceId);
  if (!found) throw new AppError(404, "No location is saved for this device.");
  return found;
}

export const deleteLocation = (deviceId) => db.prepare("DELETE FROM locations WHERE deviceId = ?").run(deviceId);
