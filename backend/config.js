// All the settings you may want to change live in this one file.
// Restart the backend after changing anything here.

export const PORT = Number(process.env.PORT) || 5000;

// LOGIN
// Other websites that may use this API. Add more with the ALLOWED_ORIGINS environment
// variable, separated by commas.
export const ALLOWED_ORIGINS = [
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  ...(process.env.ALLOWED_ORIGINS ?? "").split(",").map((text) => text.trim()).filter(Boolean),
];
export const SESSION_HOURS = 12;
// After this many wrong passwords, wait LOGIN_WAIT_MINUTES. The first limit is for one
// username from one address, the second for all usernames from one address.
export const LOGIN_MAX_TRIES = 5;
export const LOGIN_MAX_TRIES_PER_ADDRESS = 30;
export const LOGIN_WAIT_MINUTES = 15;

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
// At every update, each bin's sensor reports a new fill level that is
// 0 to SENSOR_MAX_RISE percent higher than the last one.
// The handler sets the minutes between updates on the Settings page, and the database
// keeps them. DEFAULT_SENSOR_MINUTES is used until then.
export const DEFAULT_SENSOR_MINUTES = 3;
export const SENSOR_MINUTES_MIN = 1;
export const SENSOR_MINUTES_MAX = 60;
export const SENSOR_MAX_RISE = 25;

// REAL SENSORS (ESP32 with an ultrasonic sensor, see docs/SENSOR_SETUP.md)
// Distances in cm that the sensor can measure. HC-SR04: 2 to 400.
export const SENSOR_MIN_CM = 2;
export const SENSOR_MAX_CM = 400;
export const SENSOR_MIN_RANGE_CM = 10; // "empty" and "full" must differ by at least this much
export const SENSOR_TOLERANCE_CM = 10; // farther than "empty" by more than this is ignored
// A level that differs more than SENSOR_JUMP from the last one counts only when the next
// reading is within SENSOR_CONFIRM_WITHIN of it.
export const SENSOR_JUMP = 25;
export const SENSOR_CONFIRM_WITHIN = 10;
export const SENSOR_OFFLINE_MINUTES = 3;
export const INGEST_MIN_SECONDS = 3;
export const INGEST_WRONG_KEYS = 30; // from one address in 15 minutes
export const READINGS_KEEP_DAYS = 30;

// PICKUP DETECTION
// A sensor knows the bin was emptied when its level falls by at least
// PICKUP_MIN_DROP percent and ends at PICKUP_MAX_LEFT percent or lower.
export const PICKUP_MIN_DROP = 20;
export const PICKUP_MAX_LEFT = 10;

// VERIFICATION: a simulated sensor reports this often while its stop is being checked.
export const VERIFY_READING_SECONDS = 15;

// SETTINGS THE HANDLER CAN CHANGE on the Settings page. The database keeps them; these are the
// starting values and what is allowed.
export const SETTINGS = {
  verifiedMax: { value: 15, min: 0, max: 90 },      // this level or less: verified
  partlyMax: { value: 30, min: 1, max: 95 },        // above verifiedMax up to this: partly collected
  minDrop: { value: 20, min: 1, max: 100 },         // the level must fall by at least this many points
  gpsMetres: { value: 100, min: 10, max: 5000, whole: true }, // how close the driver's GPS must be
  verifyMinutes: { value: 5, min: 1, max: 60, whole: true },  // no result after this: the handler decides
};

// SIMULATED TRUCK: how many waiting bins are emptied at each sensor update.
export const TRUCK_BINS_PER_UPDATE = 3;

// A user's shared location is deleted when it has not been updated for this long.
export const LOCATION_KEEP_HOURS = 24;

// How long a driver can undo "Mark as collected". The backend allows a little longer,
// because the button is pressed before the request arrives.
export const UNDO_SECONDS = 10;
export const UNDO_EXTRA_SECONDS = 20;

// A driver's GPS position counts as live for this long.
export const GPS_FRESH_MINUTES = 2;

// The statuses that the handler can choose. The last two come only from marking a stop as collected.
export const STATUSES = ["Pending", "Collection Required", "Collected"];
export const ALL_STATUSES = [...STATUSES, "Verifying", "Partly collected"];
export const PRIORITIES = ["Low", "Medium", "High"];

// Where the collection trucks start. SIMULATED.
export const DEPOT = {
  name: "Depot (simulated)",
  latitude: 18.984,
  longitude: 72.843,
};
