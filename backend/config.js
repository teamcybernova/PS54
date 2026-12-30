// All the settings you may want to change live in this one file.
// Restart the backend after changing anything here.

export const PORT = Number(process.env.PORT) || 5000;

// PRIORITY RULES
//   0  to lowMax            -> Low
//   above lowMax to mediumMax -> Medium
//   above mediumMax to 100  -> High
export const PRIORITY_THRESHOLDS = {
  lowMax: 40,
  mediumMax: 75,
};

// COLLECTION RULE
// When a fill level reaches this number, the status automatically becomes
// "Collection Required". This is separate from the priority rules above.
export const COLLECTION_REQUIRED_AT = 76;

// SIMULATED SENSORS
// Every SENSOR_INTERVAL_MS, each bin's sensor reports a new fill level that is
// 0 to SENSOR_MAX_RISE percent higher than the last one.
export const SENSOR_INTERVAL_MS = 3 * 60_000;
export const SENSOR_MAX_RISE = 25;

// PICKUP DETECTION
// A sensor knows the bin was emptied when its level falls by at least
// PICKUP_MIN_DROP percent and ends at PICKUP_MAX_LEFT percent or lower.
export const PICKUP_MIN_DROP = 20;
export const PICKUP_MAX_LEFT = 10;

// SIMULATED TRUCK: how many waiting bins are emptied at each sensor update.
export const TRUCK_BINS_PER_UPDATE = 3;

// A user's shared location is deleted when it has not been updated for this long.
export const LOCATION_KEEP_HOURS = 24;

export const STATUSES = ["Pending", "Collection Required", "Collected"];
export const PRIORITIES = ["Low", "Medium", "High"];

// Where the collection trucks start. SIMULATED.
export const DEPOT = {
  name: "Depot (simulated)",
  latitude: 18.984,
  longitude: 72.843,
};
