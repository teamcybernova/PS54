// All the settings you may want to change live in this one file.
// Restart the backend after changing anything here.

import path from "node:path";
import { existsSync } from "node:fs";

// Keys and addresses that differ per computer are in backend/.env (see .env.example).
// The automatic tests never read it.
const envFile = path.join(import.meta.dirname, ".env");
if (existsSync(envFile) && !process.env.NODE_TEST_CONTEXT) process.loadEnvFile(envFile);

export const PORT = Number(process.env.PORT) || 5000;

// LOGIN
// Other websites that may use this API. Add more with the ALLOWED_ORIGINS environment
// variable, separated by commas.
export const ALLOWED_ORIGINS = [
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  "https://civic-loop.netlify.app", // the website on Netlify
  ...(process.env.ALLOWED_ORIGINS ?? "").split(",").map((text) => text.trim()).filter(Boolean),
];
// Who may say what the visitor's real address is. On your own computer only Vite, on the same
// computer. On a server: the number of proxies in front of the backend (see render.yaml).
export const TRUST_PROXY = Number(process.env.TRUST_PROXY) || "loopback";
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
// A level that is lower than the last one by more than SENSOR_JUMP counts only when the next reading is
// within SENSOR_CONFIRM_WITHIN of it. For a higher level see suspectJump in SETTINGS.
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
  reportMetres: { value: 10, min: 1, max: 500, whole: true }, // how close a citizen must be to report a dustbin
  topUpKm: { value: 0.5, min: 0, max: 5 },           // Medium bins this close to a route are taken too. 0: never
  stopMinutes: { value: 5, min: 1, max: 60 },        // time at each stop, for the shift
  overdueMinutes: { value: 120, min: 5, max: 2880, whole: true }, // High for longer than this: overdue
  kmPerLitre: { value: 4, min: 0.5, max: 50 },       // for the savings estimate
  fuelPrice: { value: 95, min: 0, max: 10000 },      // per litre
  co2PerLitre: { value: 2.68, min: 0, max: 10 },     // kg of CO2 from one litre of fuel. 2.68: diesel
  // Phone numbers with the country code, separated by commas. They get an SMS about overflow and drivers who are away.
  handlerPhones: { type: "text", value: "", max: 200, pattern: /^\+[1-9]\d{7,14}(\s*,\s*\+[1-9]\d{7,14})*$/ },
  // The address of the website for the QR codes, for example https://waste.example.org
  publicUrl: { type: "text", value: "", max: 200, pattern: /^https?:\/\/[^\s/]+$/ },
  verifyMinutes: { value: 5, min: 1, max: 60, whole: true },  // no result after this: the handler decides
  // Strange readings (services/sensorCheckService.js)
  suspectJump: { value: 25, min: 5, max: 100 },     // a rise of more points than this in one step is Suspect
  suspectReadings: { value: 2, min: 1, max: 10, whole: true }, // so many more readings that agree confirm it
  fullMinutes: { value: 2, min: 0, max: 120 },       // high for this long: it counts as full
  cleanMinutes: { value: 30, min: 1, max: 1440 },    // full again in one step so soon after a collection: clean the sensor
  fastFactor: { value: 3, min: 1.5, max: 50 },       // so many times the usual rate is much faster
  fastMinutes: { value: 30, min: 10, max: 240, whole: true }, // the time that is compared with the day before
  fastMinRise: { value: 30, min: 5, max: 100 },      // with a smaller rise in that time nobody is asked
};

// ROADS (services/roadService.js). An empty OSRM_URL means: only straight lines.
export const OSRM_URL = (process.env.OSRM_URL ?? "https://router.project-osrm.org").replace(/\/+$/, "");
export const OSRM_GAP_MS = Number(process.env.OSRM_GAP_MS ?? 1000); // pause between two questions
export const OSRM_TIMEOUT_MS = 6000;
export const OSRM_WAIT_SECONDS = 60; // after a failure
export const ROADS_KEEP_DAYS = 30;
export const AVERAGE_KMH = 18; // for straight lines: a slow city speed, because roads are longer

// PREDICTION: when a dustbin will be full (services/predictionService.js)
export const PREDICT_HOURS = 24; // how much history is used
export const PREDICT_MIN_STEPS = 4; // with less than this: "Not enough data"
export const PREDICT_MIN_MINUTES = 10;
export const PREDICT_MAX_GAP_MINUTES = 90;
export const PREDICT_PICKUP_DROP = 5; // a bigger fall than this is a pickup, not noise
// The speed is worked out again when the history has grown by this share, or after this time.
export const PREDICT_GROWTH = 0.05;
export const PREDICT_KEEP_MINUTES = 60;

// MUCH FASTER THAN USUAL: what is needed before two rates are compared
export const FAST_USUAL_STEPS = 10;
export const FAST_USUAL_MINUTES = 60; // only for a real sensor
export const FAST_MIN_STEPS = 3;

// CONNECTION LOST: the app of a driver on duty calls every 10 seconds. After this long without a call
// the driver gets no new stops, and the handler gets an alert if dustbins are pending.
export const HEARTBEAT_LATE_SECONDS = 60;

// AUTOMATIC ASSIGNMENT: when nobody assigned the dustbins of a driver who is away for this long after the
// alert, and the driver did not return, the backend assigns them (services/handoverService.js). Tests use less.
export const AUTO_ASSIGN_SECONDS = Number(process.env.AUTO_ASSIGN_SECONDS) || 5 * 60;

// CAPACITY AND SHIFTS
export const MAX_LOAD_SHARE = 0.9; // collected and assigned waste together stay within 90% of the volume
export const DEFAULT_BIN_LITRES = 240;
export const DEFAULT_MAX_STOPS = 30; // per shift
export const DEFAULT_SHIFT_MINUTES = 480;
export const SHIFT_BREAK_HOURS = 6; // off duty for longer than this: a new shift starts
export const UNLOAD_MINUTES = 15; // time at the depot between two trips
export const NOISE_POINTS = 3; // a smaller difference of the level is not waste in the truck

// PHOTOS from drivers and citizens
export const PHOTO_MAX_BYTES = 1_000_000;
export const PHOTO_BODY_LIMIT = "1600kb"; // the same photo as text, plus the rest of the form
export const PHOTOS_KEEP_DAYS = 90;

// SEGREGATION: every dustbin has one type, and every truck accepts one or more of them
export const WASTE_TYPES = ["wet", "dry", "hazardous"];

// SHIFT CHECKLIST (services/checklistService.js)
export const CHECKLIST_VALID_HOURS = 4; // the driver must go on duty within this time

// LATE ACTIONS: buttons that a driver pressed without a connection.
export const ACTION_LATE_SECONDS = 30; // sent later than this: the GPS position is no longer the current one
export const ACTION_MAX_HOURS = 24; // an older time is not believed

// REPORTS FROM CITIZENS, without a login
export const REPORTS_PER_PERSON = 5; // in 15 minutes, from one address
export const REPORTS_PER_BIN = 20; // in one hour, from everybody
export const REPORT_REPEAT_MINUTES = 30; // the same thing about the same dustbin from one address
export const REPORT_TRIES = 30; // in 15 minutes, from one address: also the tries that failed
export const REPORT_TOKEN_SECONDS = 120; // a photo must be sent within this time
export const REPORT_GPS_EXTRA_M = 20; // at most this much GPS error is added to reportMetres
export const REPORT_GPS_MAX_M = 50; // with a bigger GPS error the citizen must try again

// SMS. The keys are in backend/.env.
export const SMS = {
  provider: process.env.SMS_PROVIDER || "log",
  twilio: { sid: process.env.TWILIO_ACCOUNT_SID, token: process.env.TWILIO_AUTH_TOKEN, from: process.env.TWILIO_FROM },
};
export const SMS_MAX_TRIES = 5;
export const OVERFLOW_AT = 95; // the handlers get an SMS from this level on

// IMPACT DASHBOARD (services/impactService.js)
export const OVERFLOW_ENDS_BELOW = 90; // a level that goes up and down around OVERFLOW_AT is one incident
export const IMPACT_MIN_DAYS = 3; // with fewer days (or stops) the page says that the data is limited
export const IMPACT_MIN_STOPS = 5;

// HOTSPOTS (services/hotspotService.js)
export const HOTSPOT_MIN_STEPS = 10; // with less than this for a dustbin: "Not enough data"
export const HOTSPOT_MIN_HOURS = 2;
export const HOTSPOT_DAY_HOURS = 24; // a dustbin should last this long

// SIMULATED TRUCK: how many waiting bins are emptied at each sensor update,
// while no driver is on duty.
export const TRUCK_BINS_PER_UPDATE = 3;

// A user's shared location is deleted when it has not been updated for this long.
export const LOCATION_KEEP_HOURS = 24;

// How long a driver can undo "Mark as collected". The backend allows a little longer,
// because the button is pressed before the request arrives.
export const UNDO_SECONDS = 10;
export const UNDO_EXTRA_SECONDS = 20;

// A driver's GPS position counts as live for this long.
export const GPS_FRESH_MINUTES = 2;

// The statuses that the handler can choose. The others come only from a driver, a sensor or a review.
export const STATUSES = ["Pending", "Collection Required"];
export const ALL_STATUSES = [...STATUSES, "Collected", "Verifying", "Partly collected"];
export const PRIORITIES = ["Low", "Medium", "High"];

// Where the collection trucks start. SIMULATED.
export const DEPOT = {
  name: "Depot (simulated)",
  latitude: 18.984,
  longitude: 72.843,
};
// Where trucks are emptied. The first one is the usual one. GPS at any of them confirms an unloading.
export const DUMP_SITES = [DEPOT];
