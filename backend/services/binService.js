// Everything that reads or changes bins in the database.
import { db, inTransaction } from "../database/db.js";
import { calculatePriority } from "./priorityService.js";
import { COLLECTION_REQUIRED_AT, PICKUP_MIN_DROP, PICKUP_MAX_LEFT } from "../config.js";
import { AppError } from "../middleware/errorHandler.js";

export function getAllBins({ priority, status } = {}) {
  return db
    .prepare(
      `SELECT * FROM bins
       WHERE (:priority IS NULL OR priority = :priority)
         AND (:status IS NULL OR status = :status)
       ORDER BY id`
    )
    .all({ priority: priority ?? null, status: status ?? null });
}

export function getBin(id) {
  const bin = db.prepare("SELECT * FROM bins WHERE id = ?").get(id.toUpperCase());
  if (!bin) throw new AppError(404, `Dustbin ${id} was not found.`);
  return bin;
}

export function createBin(input) {
  const id = input.id ?? nextId();
  if (db.prepare("SELECT 1 FROM bins WHERE id = ?").get(id)) {
    throw new AppError(409, `Dustbin ${id} already exists.`, { id: "This ID is already used." });
  }
  const bin = {
    id,
    location: input.location,
    latitude: input.latitude,
    longitude: input.longitude,
    fillPercentage: input.fillPercentage,
    priority: calculatePriority(input.fillPercentage),
    status: input.status ?? statusAfterFillChange("Pending", 0, input.fillPercentage),
    lastUpdated: new Date().toISOString(),
  };
  db.prepare(
    `INSERT INTO bins VALUES
     (:id, :location, :latitude, :longitude, :fillPercentage, :priority, :status, :lastUpdated)`
  ).run(bin);
  return getBin(id);
}

// Every change to a bin goes through here, so the priority and the
// timestamp can never be forgotten.
export function updateBin(id, changes) {
  const old = getBin(id);
  const bin = { ...old, ...changes, id: old.id };

  bin.priority = calculatePriority(bin.fillPercentage);
  if (!changes.status) {
    bin.status = statusAfterFillChange(old.status, old.fillPercentage, bin.fillPercentage);
  }
  bin.lastUpdated = new Date().toISOString();

  const { id: binId, ...rest } = bin;
  db.prepare(
    `UPDATE bins SET location = :location, latitude = :latitude, longitude = :longitude,
       fillPercentage = :fillPercentage, priority = :priority, status = :status,
       lastUpdated = :lastUpdated
     WHERE id = :binId`
  ).run({ ...rest, binId });

  // Keep a history of collections for the analytics page.
  if (bin.status === "Collected" && old.status !== "Collected") {
    db.prepare(
      "INSERT INTO collections (binId, location, fillPercentage, collectedAt) VALUES (?, ?, ?, ?)"
    ).run(bin.id, bin.location, old.fillPercentage, bin.lastUpdated);
  }
  return getBin(binId);
}

export function deleteBin(id) {
  const bin = getBin(id);
  db.prepare("DELETE FROM bins WHERE id = ?").run(bin.id);
  return bin;
}

// Pretends time has passed: every bin gains between min% and max% waste.
export function simulateAll(min = 3, max = 15) {
  return inTransaction(() =>
    getAllBins().map((bin) => {
      if (bin.fillPercentage >= 100) return bin;
      const added = min + Math.floor(Math.random() * (max - min + 1));
      if (added === 0) return bin;
      return updateBin(bin.id, { fillPercentage: Math.min(100, bin.fillPercentage + added) });
    })
  );
}

// Chooses the status when the fill level changes and nobody picked one.
function statusAfterFillChange(oldStatus, oldFill, newFill) {
  if (newFill === oldFill) return oldStatus;
  // A sudden drop to nearly empty means the driver picked the waste up.
  if (newFill <= PICKUP_MAX_LEFT && oldFill - newFill >= PICKUP_MIN_DROP) return "Collected";
  if (newFill >= COLLECTION_REQUIRED_AT) return "Collection Required";
  if (oldStatus === "Collected" && newFill < oldFill) return "Collected";
  return "Pending";
}

// B001, B002 ... finds the next free number.
function nextId() {
  const numbers = db
    .prepare("SELECT id FROM bins").all()
    .map((row) => /^B(\d+)$/.exec(row.id))
    .filter(Boolean)
    .map((match) => Number(match[1]));
  return "B" + String(Math.max(0, ...numbers) + 1).padStart(3, "0");
}
