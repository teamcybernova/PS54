// Opens the SQLite database and creates the tables if they do not exist.
// SQLite is built into Node.js 22.13+, so there is nothing extra to install.
import { DatabaseSync } from "node:sqlite";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { sampleBins } from "./sampleBins.js";
import { sampleTrucks, sampleDrivers } from "./sampleFleet.js";
import { calculatePriority } from "../services/priorityService.js";
import { COLLECTION_REQUIRED_AT, DEFAULT_BIN_LITRES, DEFAULT_MAX_STOPS, DEFAULT_SHIFT_MINUTES } from "../config.js";

const folder = path.dirname(fileURLToPath(import.meta.url));
const dbFile = process.env.DB_FILE || path.join(folder, "waste.db");

export const db = new DatabaseSync(dbFile);

// Wait for the setup script instead of failing when both use the file at once.
db.exec("PRAGMA busy_timeout = 3000");

db.exec(`
  CREATE TABLE IF NOT EXISTS bins (
    id             TEXT PRIMARY KEY,
    location       TEXT NOT NULL,
    latitude       REAL NOT NULL,
    longitude      REAL NOT NULL,
    fillPercentage REAL NOT NULL CHECK (fillPercentage BETWEEN 0 AND 100),
    priority       TEXT NOT NULL,
    status         TEXT NOT NULL,
    lastUpdated    TEXT NOT NULL
  );

  -- One row is added here every time a bin is collected.
  CREATE TABLE IF NOT EXISTS collections (
    number         INTEGER PRIMARY KEY AUTOINCREMENT,
    binId          TEXT NOT NULL,
    location       TEXT NOT NULL,
    fillPercentage REAL NOT NULL,
    collectedAt    TEXT NOT NULL
  );

  -- The latest location shared by each browser. deviceId is a random ID.
  CREATE TABLE IF NOT EXISTS locations (
    deviceId       TEXT PRIMARY KEY,
    latitude       REAL NOT NULL,
    longitude      REAL NOT NULL,
    accuracy       REAL,
    updatedAt      TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS trucks (
    id             TEXT PRIMARY KEY,
    plate          TEXT NOT NULL UNIQUE
  );

  -- UNIQUE on assignedTruckId: one truck can have only one driver.
  CREATE TABLE IF NOT EXISTS drivers (
    id              TEXT PRIMARY KEY,
    name            TEXT NOT NULL,
    assignedTruckId TEXT UNIQUE REFERENCES trucks (id) ON DELETE SET NULL,
    isOnline        INTEGER NOT NULL DEFAULT 0 CHECK (isOnline IN (0, 1)),
    lat             REAL NOT NULL,
    lng             REAL NOT NULL,
    area            TEXT,
    lastSeenAt      TEXT NOT NULL,
    gpsAt           TEXT -- when the driver's own device last sent its position
  );

  -- When each driver was on duty. endedAt is NULL while they still are.
  CREATE TABLE IF NOT EXISTS dutyPeriods (
    driverId       TEXT NOT NULL REFERENCES drivers (id) ON DELETE CASCADE,
    startedAt      TEXT NOT NULL,
    endedAt        TEXT
  );

  -- Who must collect which dustbin. binId is the primary key, so the database itself
  -- refuses to give one dustbin to two drivers.
  CREATE TABLE IF NOT EXISTS assignments (
    binId          TEXT PRIMARY KEY REFERENCES bins (id) ON DELETE CASCADE,
    driverId       TEXT NOT NULL REFERENCES drivers (id) ON DELETE CASCADE,
    position       INTEGER NOT NULL, -- place in the driver's visit order
    assignedAt     TEXT NOT NULL
  );

  -- Dustbins the handler took from a driver. They are not given back to that driver automatically.
  CREATE TABLE IF NOT EXISTS releasedStops (
    binId          TEXT PRIMARY KEY REFERENCES bins (id) ON DELETE CASCADE,
    driverId       TEXT NOT NULL REFERENCES drivers (id) ON DELETE CASCADE
  );

  -- Stops that drivers finished. thisTrip = 1 counts in the driver's progress.
  -- distanceM is how far GPS showed the driver from the dustbin (NULL without GPS).
  -- needsCheck = 1 was far away: the handler should look at it.
  CREATE TABLE IF NOT EXISTS completedStops (
    number         INTEGER PRIMARY KEY AUTOINCREMENT,
    binId          TEXT NOT NULL,
    location       TEXT NOT NULL,
    driverId       TEXT NOT NULL REFERENCES drivers (id) ON DELETE CASCADE,
    completedAt    TEXT NOT NULL,
    thisTrip       INTEGER NOT NULL DEFAULT 1,
    distanceM      INTEGER,
    needsCheck     INTEGER NOT NULL DEFAULT 0
  );

  -- A driver account belongs to one driver. A handler (admin) has no driver.
  CREATE TABLE IF NOT EXISTS users (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    username       TEXT NOT NULL UNIQUE COLLATE NOCASE,
    passwordHash   TEXT NOT NULL,
    role           TEXT NOT NULL CHECK (role IN ('handler', 'driver')),
    driverId       TEXT UNIQUE REFERENCES drivers (id) ON DELETE CASCADE,
    createdAt      TEXT NOT NULL,
    CHECK ((role = 'driver') = (driverId IS NOT NULL))
  );

  -- Settings that the handler changes on the website.
  CREATE TABLE IF NOT EXISTS settings (
    name           TEXT PRIMARY KEY,
    value          TEXT NOT NULL
  );

  -- A real sensor. A dustbin without a row here is simulated.
  CREATE TABLE IF NOT EXISTS devices (
    binId          TEXT PRIMARY KEY REFERENCES bins (id) ON DELETE CASCADE,
    keyHash        TEXT NOT NULL UNIQUE,
    emptyCm        REAL NOT NULL, -- distance from the sensor to the bottom
    fullCm         REAL NOT NULL, -- distance when the dustbin is full
    createdAt      TEXT NOT NULL,
    lastContactAt  TEXT,          -- when it last sent anything
    lastReadingAt  TEXT           -- when it last sent something that could be used
  );

  -- Every reading of every sensor. accepted = 0: ignored, for the reason beside it.
  CREATE TABLE IF NOT EXISTS readings (
    number         INTEGER PRIMARY KEY AUTOINCREMENT,
    binId          TEXT NOT NULL REFERENCES bins (id) ON DELETE CASCADE,
    level          REAL,
    distanceCm     REAL,
    source         TEXT NOT NULL,
    accepted       INTEGER NOT NULL DEFAULT 1,
    reason         TEXT,
    at             TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS readingsOfBin ON readings (binId, number);
  CREATE INDEX IF NOT EXISTS readingsByTime ON readings (at);
  CREATE INDEX IF NOT EXISTS readingsOfBinByTime ON readings (binId, at);

  -- Answers of the road server, so the same question is asked only once.
  CREATE TABLE IF NOT EXISTS roadLegs (
    fromKey        TEXT NOT NULL,
    toKey          TEXT NOT NULL,
    km             REAL NOT NULL,
    minutes        REAL NOT NULL,
    at             TEXT NOT NULL,
    PRIMARY KEY (fromKey, toKey)
  );
  CREATE TABLE IF NOT EXISTS roadRoutes (
    key            TEXT PRIMARY KEY, -- the points of the route
    km             REAL NOT NULL,
    minutes        REAL NOT NULL,
    line           TEXT NOT NULL,    -- [[latitude, longitude], ...]
    at             TEXT NOT NULL
  );

  -- "Can't collect". decision is NULL until the handler decides.
  CREATE TABLE IF NOT EXISTS problems (
    number         INTEGER PRIMARY KEY AUTOINCREMENT,
    binId          TEXT NOT NULL REFERENCES bins (id) ON DELETE CASCADE,
    driverId       TEXT NOT NULL REFERENCES drivers (id) ON DELETE CASCADE,
    type           TEXT NOT NULL,
    photoId        INTEGER,
    actionAt       TEXT NOT NULL,
    createdAt      TEXT NOT NULL,
    decision       TEXT,
    decidedBy      TEXT,
    decidedAt      TEXT
  );
  CREATE TABLE IF NOT EXISTS photos (
    number         INTEGER PRIMARY KEY AUTOINCREMENT,
    type           TEXT NOT NULL,
    data           BLOB NOT NULL,
    createdAt      TEXT NOT NULL
  );
  -- The checklist before a shift. The names are kept as they were, also when the driver or truck is deleted.
  CREATE TABLE IF NOT EXISTS shiftChecks (
    number         INTEGER PRIMARY KEY AUTOINCREMENT,
    driverId       TEXT REFERENCES drivers (id) ON DELETE SET NULL,
    driverName     TEXT NOT NULL,
    truckId        TEXT REFERENCES trucks (id) ON DELETE SET NULL,
    plate          TEXT NOT NULL,
    items          TEXT NOT NULL, -- JSON: { part: true when it is OK }
    note           TEXT,
    state          TEXT NOT NULL, -- passed, waiting, approved or rejected
    createdAt      TEXT NOT NULL,
    decidedBy      TEXT,
    decidedAt      TEXT,
    reason         TEXT,
    usedAt         TEXT -- when the driver went on duty with it
  );
  -- The dumping site log. The names are kept as they were.
  CREATE TABLE IF NOT EXISTS unloads (
    number         INTEGER PRIMARY KEY AUTOINCREMENT,
    truckId        TEXT REFERENCES trucks (id) ON DELETE SET NULL,
    plate          TEXT NOT NULL,
    driverName     TEXT,
    site           TEXT NOT NULL,
    types          TEXT NOT NULL, -- JSON: { type of waste: litres }
    litres         REAL NOT NULL, -- an estimate from the levels of the dustbins
    at             TEXT NOT NULL,
    confirmedAt    TEXT, -- NULL: the handler must confirm
    confirmedBy    TEXT  -- gps, or the handler's username
  );
  CREATE TABLE IF NOT EXISTS citizenReports (
    number         INTEGER PRIMARY KEY AUTOINCREMENT,
    binId          TEXT NOT NULL REFERENCES bins (id) ON DELETE CASCADE,
    kind           TEXT NOT NULL,
    photoId        INTEGER,
    count          INTEGER NOT NULL DEFAULT 1, -- how many people said the same
    createdAt      TEXT NOT NULL,
    lastAt         TEXT NOT NULL,
    decision       TEXT,
    decidedBy      TEXT,
    decidedAt      TEXT
  );
  -- One for each citizen's report. Several can belong to the same entry. No name, address or place is saved.
  CREATE TABLE IF NOT EXISTS reportTickets (
    ticket         TEXT PRIMARY KEY,
    reportNumber   INTEGER NOT NULL REFERENCES citizenReports (number) ON DELETE CASCADE,
    photoId        INTEGER,
    distanceM      INTEGER NOT NULL,
    createdAt      TEXT NOT NULL
  );
  -- Permission to send one photo. Only a fingerprint of the token is kept.
  CREATE TABLE IF NOT EXISTS reportTokens (
    hash           TEXT PRIMARY KEY,
    binId          TEXT NOT NULL,
    expiresAt      TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS smsMessages (
    number         INTEGER PRIMARY KEY AUTOINCREMENT,
    phone          TEXT NOT NULL,
    text           TEXT NOT NULL,
    status         TEXT NOT NULL, -- waiting, sending, sent, logged (test mode) or failed
    tries          INTEGER NOT NULL DEFAULT 0,
    error          TEXT,
    createdAt      TEXT NOT NULL,
    sentAt         TEXT
  );
  -- What was already said to whom. The key is unique, so nothing is said twice.
  CREATE TABLE IF NOT EXISTS smsSent (
    key            TEXT PRIMARY KEY,
    at             TEXT NOT NULL
  );
  -- Messages for the handler.
  CREATE TABLE IF NOT EXISTS alerts (
    number         INTEGER PRIMARY KEY AUTOINCREMENT,
    kind           TEXT NOT NULL,
    binId          TEXT REFERENCES bins (id) ON DELETE CASCADE,
    driverId       TEXT REFERENCES drivers (id) ON DELETE CASCADE,
    details        TEXT,
    createdAt      TEXT NOT NULL,
    seenAt         TEXT
  );
  -- Messages for a driver, shown in their app until they close them.
  CREATE TABLE IF NOT EXISTS driverMessages (
    number         INTEGER PRIMARY KEY AUTOINCREMENT,
    driverId       TEXT NOT NULL REFERENCES drivers (id) ON DELETE CASCADE,
    kind           TEXT NOT NULL,
    details        TEXT NOT NULL,
    createdAt      TEXT NOT NULL,
    seenAt         TEXT
  );
  -- Actions of drivers that were already done, so one that is sent twice counts once.
  CREATE TABLE IF NOT EXISTS syncedActions (
    id             TEXT PRIMARY KEY,
    driverId       TEXT NOT NULL REFERENCES drivers (id) ON DELETE CASCADE,
    code           INTEGER NOT NULL,
    answer         TEXT NOT NULL,
    at             TEXT NOT NULL
  );

  -- What happened after a driver marked a stop as collected (services/verificationService.js).
  CREATE TABLE IF NOT EXISTS verifications (
    number         INTEGER PRIMARY KEY AUTOINCREMENT,
    binId          TEXT NOT NULL REFERENCES bins (id) ON DELETE CASCADE,
    driverId       TEXT NOT NULL REFERENCES drivers (id) ON DELETE CASCADE,
    state          TEXT NOT NULL,
    reason         TEXT,
    baseline       REAL NOT NULL, -- the level before the pickup
    level          REAL,          -- the median of the new readings
    distanceM      INTEGER,       -- NULL without GPS
    afterReading   INTEGER NOT NULL, -- only readings with a higher number are new
    actionAt       TEXT NOT NULL, -- when the driver pressed the button
    startedAt      TEXT NOT NULL, -- when the backend heard of it
    endedAt        TEXT,
    decidedBy      TEXT
  );
  -- The database itself refuses a second open check of one dustbin.
  CREATE UNIQUE INDEX IF NOT EXISTS oneOpenCheck ON verifications (binId) WHERE state IN ('waiting', 'review', 'partly');

  -- Strange readings (services/flagService.js). Open until closedAt is set.
  CREATE TABLE IF NOT EXISTS sensorFlags (
    number         INTEGER PRIMARY KEY AUTOINCREMENT,
    binId          TEXT NOT NULL REFERENCES bins (id) ON DELETE CASCADE,
    kind           TEXT NOT NULL,
    holds          INTEGER NOT NULL, -- 1: no driver is sent
    level          REAL NOT NULL,
    levelBefore    REAL,
    readingNumber  INTEGER,
    cause          TEXT,
    times          REAL,             -- how many times the usual rate
    createdAt      TEXT NOT NULL,
    closedAt       TEXT,
    decision       TEXT,
    decidedBy      TEXT
  );
  CREATE UNIQUE INDEX IF NOT EXISTS oneOpenFlag ON sensorFlags (binId, kind) WHERE closedAt IS NULL;

  CREATE TABLE IF NOT EXISTS decisions (
    number         INTEGER PRIMARY KEY AUTOINCREMENT,
    at             TEXT NOT NULL,
    binId          TEXT,
    location       TEXT,
    driverId       TEXT,
    driverName     TEXT,
    result         TEXT NOT NULL,
    reason         TEXT,
    level          REAL,
    baseline       REAL,
    distanceM      INTEGER,
    actor          TEXT NOT NULL,
    details        TEXT
  );

  -- Only a hash of the cookie is saved, so a copy of this file cannot be used to log in.
  CREATE TABLE IF NOT EXISTS sessions (
    tokenHash      TEXT PRIMARY KEY,
    userId         INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    expiresAt      TEXT NOT NULL
  );
`);

// Columns that were added later, also for a database file from an older version.
function addColumn(table, name, type) {
  if (!db.prepare(`PRAGMA table_info(${table})`).all().some((column) => column.name === name)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`);
  }
}
addColumn("assignments", "levelAtStart", "REAL"); // the fill level when the driver got the stop
addColumn("bins", "sizeL", `REAL NOT NULL DEFAULT ${DEFAULT_BIN_LITRES}`);
addColumn("bins", "onHold", "INTEGER NOT NULL DEFAULT 0"); // 1: the handler decided that nobody collects it now
addColumn("bins", "highSince", "TEXT"); // since when it has been High
addColumn("drivers", "heartbeatAt", "TEXT"); // when the driver's app was last heard
addColumn("verifications", "note", "TEXT"); // the reason that the handler typed in
addColumn("decisions", "note", "TEXT");
addColumn("drivers", "phone", "TEXT"); // for SMS
addColumn("completedStops", "lat", "REAL");
addColumn("completedStops", "lng", "REAL");
addColumn("trucks", "type", "TEXT");
addColumn("trucks", "capacityL", "REAL"); // NULL: the handler has not entered it yet
addColumn("trucks", "compaction", "REAL NOT NULL DEFAULT 1");
addColumn("trucks", "collectedL", "REAL NOT NULL DEFAULT 0"); // what is in the truck now
addColumn("trucks", "unloadedAt", "TEXT");
addColumn("bins", "wanted", "INTEGER NOT NULL DEFAULT 0"); // 1: the handler chose "Collection Required", so it stays also below 76%
addColumn("trucks", "unloadAskedL", "REAL"); // what was in it then
addColumn("trucks", "unloadAskedAt", "TEXT"); // the driver says it is empty, and the handler must confirm
addColumn("drivers", "maxStops", `INTEGER NOT NULL DEFAULT ${DEFAULT_MAX_STOPS}`);
addColumn("drivers", "shiftMinutes", `INTEGER NOT NULL DEFAULT ${DEFAULT_SHIFT_MINUTES}`);
addColumn("drivers", "shiftStartedAt", "TEXT");
addColumn("drivers", "offDutyAt", "TEXT");
addColumn("verifications", "truckId", "TEXT");
addColumn("alerts", "assignAt", "TEXT"); // a driver is away: when their dustbins are assigned automatically
addColumn("bins", "fullSince", "TEXT"); // since when the sensor says that it is full
// What the sensor said when somebody reported the dustbin, and what the handler thinks of that: "right" or "wrong".
for (const table of ["problems", "citizenReports"]) {
  addColumn(table, "readingNumber", "INTEGER");
  addColumn(table, "readingLevel", "REAL");
  addColumn(table, "readingAt", "TEXT");
  addColumn(table, "readingAnswer", "TEXT");
}
addColumn("bins", "wasteType", "TEXT NOT NULL DEFAULT 'dry'"); // wet, dry or hazardous
addColumn("trucks", "accepts", "TEXT NOT NULL DEFAULT 'wet,dry'"); // the types that this truck may take
addColumn("citizenReports", "reviewAt", "TEXT"); // since when somebody is looking at it
addColumn("verifications", "removedL", "REAL NOT NULL DEFAULT 0"); // litres that this check added to the truck

// Drivers who were on duty when the older version was stopped.
db.prepare(`INSERT INTO dutyPeriods (driverId, startedAt) SELECT id, ? FROM drivers
  WHERE isOnline = 1 AND id NOT IN (SELECT driverId FROM dutyPeriods WHERE endedAt IS NULL)`).run(new Date().toISOString());

// Runs several database changes together: either all succeed or none do.
// Inside another inTransaction it simply joins the outer one.
let open = false;
export function inTransaction(work) {
  if (open) return work();
  db.exec("BEGIN IMMEDIATE");
  open = true;
  try {
    const result = work();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  } finally {
    open = false;
  }
}

// High dustbins without a start time, for example from an older version, count from now.
function startHighTimes() {
  db.prepare("UPDATE bins SET highSince = CASE WHEN priority = 'High' THEN COALESCE(highSince, ?) END").run(new Date().toISOString());
}

// Deletes everything and puts the simulated sample bins back. A dustbin with a real sensor stays,
// with its level and its key: otherwise the ESP32 would need a new program after every reset.
export function loadSampleData() {
  inTransaction(() => {
    db.exec("DELETE FROM collections; DELETE FROM citizenReports; DELETE FROM smsSent; DELETE FROM decisions; DELETE FROM verifications; DELETE FROM problems; DELETE FROM alerts; DELETE FROM sensorFlags; DELETE FROM assignments; DELETE FROM bins WHERE id NOT IN (SELECT binId FROM devices);");
    db.prepare("UPDATE bins SET status = CASE WHEN fillPercentage >= ? THEN 'Collection Required' ELSE 'Pending' END").run(COLLECTION_REQUIRED_AT);
    const insert = db.prepare(
      `INSERT INTO bins (id, location, latitude, longitude, fillPercentage, priority, status, lastUpdated, wasteType)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING`
    );
    const firstReading = db.prepare("INSERT INTO readings (binId, level, source, at) VALUES (?, ?, 'manual', ?)");
    const now = new Date().toISOString();
    for (const [id, location, latitude, longitude, fill, wasteType] of sampleBins) {
      const status = fill >= COLLECTION_REQUIRED_AT ? "Collection Required" : "Pending";
      const { changes } = insert.run(id, location, latitude, longitude, fill, calculatePriority(fill), status, now, wasteType);
      if (changes) firstReading.run(id, fill, now);
    }
    db.exec("UPDATE bins SET onHold = 0, wanted = 0, highSince = NULL, fullSince = NULL");
    startHighTimes();
  });
}

// Puts the sample trucks and drivers back. Drivers the handler added are deleted together
// with their logins; the logins of the sample drivers stay.
export function loadSampleFleet() {
  inTransaction(() => {
    const marks = (list) => list.map(() => "?").join(", ");
    const ids = (list) => list.map(([id]) => id);
    db.exec("UPDATE bins SET status = 'Collection Required' WHERE status IN ('Verifying', 'Partly collected'); DELETE FROM verifications; DELETE FROM problems; DELETE FROM alerts; UPDATE bins SET onHold = 0, wanted = 0;");
    db.exec("DELETE FROM assignments; DELETE FROM releasedStops; DELETE FROM completedStops; DELETE FROM dutyPeriods; DELETE FROM driverMessages; DELETE FROM shiftChecks; DELETE FROM unloads; UPDATE drivers SET assignedTruckId = NULL;");
    db.prepare(`DELETE FROM drivers WHERE id NOT IN (${marks(sampleDrivers)})`).run(...ids(sampleDrivers));
    db.exec("DELETE FROM trucks");
    for (const truck of sampleTrucks) db.prepare("INSERT INTO trucks (id, plate, type, capacityL) VALUES (?, ?, ?, ?)").run(...truck);

    const now = new Date().toISOString();
    for (const [id, name, truckId, binId] of sampleDrivers) {
      const [, area, lat, lng] = sampleBins.find(([sampleId]) => sampleId === binId);
      db.prepare(
        `INSERT INTO drivers (id, name, assignedTruckId, isOnline, lat, lng, area, lastSeenAt, gpsAt)
         VALUES (?, ?, ?, 0, ?, ?, ?, ?, NULL)
         ON CONFLICT (id) DO UPDATE SET name = excluded.name, assignedTruckId = excluded.assignedTruckId,
           isOnline = 0, lat = excluded.lat, lng = excluded.lng, area = excluded.area,
           lastSeenAt = excluded.lastSeenAt, gpsAt = NULL,
           maxStops = ?, shiftMinutes = ?, shiftStartedAt = NULL, offDutyAt = NULL, heartbeatAt = NULL`
      ).run(id, name, truckId, lat, lng, area, now, DEFAULT_MAX_STOPS, DEFAULT_SHIFT_MINUTES);
    }
  });
}

// First run only: fill the empty database with sample data.
// (user_version stops the samples coming back if you delete everything yourself.
// 0 = new file, 1 = before the fleet was stored here, 2 = before trucks had a volume.)
const { user_version: version } = db.prepare("PRAGMA user_version").get();
if (version < 1) loadSampleData();
if (version < 2) {
  loadSampleFleet();
}
if (version < 3) {
  // The sample trucks of an older version get their volume. Trucks that the handler added wait for theirs.
  for (const [, plate, type, capacityL] of sampleTrucks) {
    db.prepare("UPDATE trucks SET type = ?, capacityL = ? WHERE plate = ? AND capacityL IS NULL").run(type, capacityL, plate);
  }
  db.exec("PRAGMA user_version = 3");
}

// Alerts of an older version with the automatic handover. awayService.js opens new ones where needed.
db.prepare("UPDATE alerts SET seenAt = ? WHERE kind IN ('handoverFailed', 'cantContinue') AND seenAt IS NULL").run(new Date().toISOString());

// If the thresholds in config.js were changed, correct the saved priorities.
for (const bin of db.prepare("SELECT id, fillPercentage, priority FROM bins").all()) {
  const priority = calculatePriority(bin.fillPercentage);
  if (priority !== bin.priority) {
    db.prepare("UPDATE bins SET priority = ? WHERE id = ?").run(priority, bin.id);
  }
}
startHighTimes();
