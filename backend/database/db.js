// Opens the SQLite database and creates the tables if they do not exist.
// SQLite is built into Node.js 22.13+, so there is nothing extra to install.
import { DatabaseSync } from "node:sqlite";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { sampleBins } from "./sampleBins.js";
import { calculatePriority } from "../services/priorityService.js";
import { COLLECTION_REQUIRED_AT } from "../config.js";

const folder = path.dirname(fileURLToPath(import.meta.url));
const dbFile = process.env.DB_FILE || path.join(folder, "waste.db");

export const db = new DatabaseSync(dbFile);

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
`);

// Runs several database changes together: either all succeed or none do.
export function inTransaction(work) {
  db.exec("BEGIN");
  try {
    const result = work();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

// Deletes everything and puts the simulated sample bins back.
export function loadSampleData() {
  inTransaction(() => {
    db.exec("DELETE FROM collections; DELETE FROM bins;");
    const insert = db.prepare(
      `INSERT INTO bins (id, location, latitude, longitude, fillPercentage, priority, status, lastUpdated)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const now = new Date().toISOString();
    for (const [id, location, latitude, longitude, fill] of sampleBins) {
      const status = fill >= COLLECTION_REQUIRED_AT ? "Collection Required" : "Pending";
      insert.run(id, location, latitude, longitude, fill, calculatePriority(fill), status, now);
    }
  });
}

// First run only: fill the empty database with sample bins.
// (user_version stops the samples coming back if you delete every bin yourself.)
if (db.prepare("PRAGMA user_version").get().user_version === 0) {
  loadSampleData();
  db.exec("PRAGMA user_version = 1");
}

// If the thresholds in config.js were changed, correct the saved priorities.
for (const bin of db.prepare("SELECT id, fillPercentage, priority FROM bins").all()) {
  const priority = calculatePriority(bin.fillPercentage);
  if (priority !== bin.priority) {
    db.prepare("UPDATE bins SET priority = ? WHERE id = ?").run(priority, bin.id);
  }
}
