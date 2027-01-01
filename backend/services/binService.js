// Everything that reads or changes bins in the database.
import { db, inTransaction } from "../database/db.js";
import { assignWaitingBins, completeStop, mustAccept, mustStillFit, ownerOf, unlock } from "./assignmentService.js";
import { calculatePriority } from "./priorityService.js";
import { addReading } from "./readingService.js";
import { closeFlag, openFlag } from "./flagService.js";
import { checkLevel, noteLevel } from "./sensorCheckService.js";
import { getSetting } from "./settingsService.js";
import { COLLECTION_REQUIRED_AT, DEFAULT_BIN_LITRES, PICKUP_MIN_DROP, PICKUP_MAX_LEFT } from "../config.js";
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

// A dustbin with a real sensor. Only that sensor may change its level.
export const isReal = (id) => Boolean(db.prepare("SELECT 1 FROM devices WHERE binId = ?").get(id));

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
    status: input.status ?? statusAfterFillChange({ status: "Pending", fillPercentage: 0 }, input.fillPercentage, "manual"),
    lastUpdated: new Date().toISOString(),
    sizeL: input.sizeL ?? DEFAULT_BIN_LITRES,
    wasteType: input.wasteType ?? "dry",
  };
  db.prepare(
    `INSERT INTO bins (id, location, latitude, longitude, fillPercentage, priority, status, lastUpdated, sizeL, wasteType, highSince)
     VALUES (:id, :location, :latitude, :longitude, :fillPercentage, :priority, :status, :lastUpdated, :sizeL, :wasteType,
       CASE WHEN :priority = 'High' THEN :lastUpdated END)`
  ).run(bin);
  addReading(id, bin.fillPercentage, "manual");
  assignWaitingBins();
  return getBin(id);
}

// details: { source, distanceCm } of a reading, { distanceM, collectedFrom } of a driver's collection,
// { verdict: true }: verificationService.js decided about a stop. { since }: when the level was first seen.
// { isWritten: true }: the handler believes a reading that is already in the history.
export function updateBin(id, changes, details) {
  return inTransaction(() => {
    const bin = changeBin(id, changes, details);
    assignWaitingBins(); // it may be full now
    return bin;
  });
}

const BEING_CHECKED = ["Verifying", "Partly collected"]; // locked, until the sensor or the handler decides

// Every change to a bin goes through here, so the priority, the timestamp
// and the driver's route can never be forgotten.
function changeBin(id, changes, { source = "manual", distanceCm, verdict, collectedFrom, since, isWritten, ...stop } = {}) {
  const old = getBin(id);
  if (isReal(old.id) && source !== "sensor" && "fillPercentage" in changes) {
    throw new AppError(409, `Dustbin ${old.id} has a real sensor. Only the sensor can change its level.`, undefined, "realSensor");
  }
  const driverId = ownerOf(old.id);
  // Only the sensor or a review decides about a stop that is being checked (verificationService.js).
  if (changes.status && !verdict && BEING_CHECKED.includes(old.status)) {
    throw new AppError(409, "This stop is being checked. Decide about it in the review.", undefined, "beingChecked");
  }
  const bin = { ...old, ...changes, id: old.id };

  bin.priority = calculatePriority(bin.fillPercentage);
  bin.lastUpdated = new Date().toISOString();
  // For a sensor, full means: high for some time. The clock (confirmFull) looks again later.
  const isHigh = !changes.status && bin.fillPercentage >= COLLECTION_REQUIRED_AT;
  const fullSince = !isHigh || (!old.fullSince && bin.fillPercentage === old.fillPercentage) ? null : old.fullSince ?? since ?? bin.lastUpdated;
  if (!changes.status) {
    const isSure = !["sensor", "simulated"].includes(source) || isWritten || (fullSince !== null && Date.now() - Date.parse(fullSince) >= getSetting("fullMinutes") * 60_000);
    // A bin on a driver's route stays there until somebody says it was collected.
    bin.status = driverId ? old.status : statusAfterFillChange(old, bin.fillPercentage, source, isSure);
  }

  const { id: binId, location, latitude, longitude, fillPercentage, priority, status, lastUpdated, sizeL, wasteType } = bin;
  db.prepare(
    `UPDATE bins SET location = :location, latitude = :latitude, longitude = :longitude,
       fillPercentage = :fillPercentage, priority = :priority, status = :status,
       lastUpdated = :lastUpdated, sizeL = :sizeL, wasteType = :wasteType, fullSince = :fullSince,
       highSince = CASE WHEN :priority = 'High' THEN COALESCE(highSince, :lastUpdated) END,
       onHold = CASE WHEN :status = 'Collection Required' THEN onHold ELSE 0 END,
       wanted = CASE WHEN :status IN ('Pending', 'Collected') THEN 0 WHEN :isWanted THEN 1 ELSE wanted END
     WHERE id = :binId`
  ).run({ binId, location, latitude, longitude, fillPercentage, priority, status, lastUpdated, sizeL, wasteType, fullSince, isWanted: changes.status === "Collection Required" && !verdict ? 1 : 0 });
  if ("fillPercentage" in changes && !isWritten) addReading(binId, bin.fillPercentage, source, { distanceCm });
  if (source === "manual") {
    // The handler says what is in it, or sends a driver. That answers the question about the reading.
    const isAnswer = !verdict && (bin.fillPercentage !== old.fillPercentage || (bin.status !== old.status && bin.status === "Collection Required"));
    if (isAnswer) for (const kind of ["jump", "cleaning"]) closeFlag(openFlag(binId, kind), "checked", "handler");
  } else if ("fillPercentage" in changes && !isWritten) noteLevel(old, bin.fillPercentage, source);

  if (driverId && bin.sizeL > old.sizeL) mustStillFit(driverId);
  if (driverId && bin.wasteType !== old.wasteType) mustAccept(driverId);

  if (driverId && bin.status === "Collected") completeStop(bin, driverId, stop);
  else if (driverId && bin.status !== "Collection Required" && !BEING_CHECKED.includes(bin.status)) unlock(bin.id); // the handler cancelled it

  if (bin.status !== "Collection Required") db.prepare("DELETE FROM releasedStops WHERE binId = ?").run(bin.id);

  // Keep a history of collections for the analytics page.
  if (bin.status === "Collected" && old.status !== "Collected") {
    db.prepare(
      "INSERT INTO collections (binId, location, fillPercentage, collectedAt) VALUES (?, ?, ?, ?)"
    ).run(bin.id, bin.location, collectedFrom ?? old.fillPercentage, bin.lastUpdated);
  }
  return getBin(binId);
}

export function deleteBin(id) {
  const bin = getBin(id);
  db.prepare("DELETE FROM bins WHERE id = ?").run(bin.id);
  return bin;
}

// Pretends time has passed: every simulated bin gains between min% and max% waste.
export function simulateAll(min = 3, max = 15, source = "demo") {
  return inTransaction(() => {
    const changed = getAllBins().map((bin) => {
      if (isReal(bin.id) || bin.status === "Verifying") return bin; // see reportForChecks
      const added = Math.min(100 - bin.fillPercentage, min + Math.floor(Math.random() * (max - min + 1)));
      const level = bin.fillPercentage + added;
      const { accepted, since } = source === "simulated" ? checkLevel(bin, level, source) : { accepted: true };
      if (!accepted) return bin;
      if (added > 0) return changeBin(bin.id, { fillPercentage: level }, { source, since });
      addReading(bin.id, bin.fillPercentage, source); // nothing new, but the sensor did report
      if (source === "simulated") noteLevel(bin, bin.fillPercentage, source); // a normal reading clears a Suspect one
      return bin;
    });
    assignWaitingBins(); // once, so the fullest of all new bins is given out first
    return changed;
  });
}

// Chooses the status when the fill level changes and nobody picked one.
// isSure: it was high for long enough.
function statusAfterFillChange({ status: oldStatus, fillPercentage: oldFill, wanted, onHold }, newFill, source, isSure = true) {
  if (newFill === oldFill) return oldStatus;
  // A sensor that sees a sudden drop to nearly empty: somebody picked the waste up.
  // A level that was typed in proves nothing.
  if (source !== "manual" && newFill <= PICKUP_MAX_LEFT && oldFill - newFill >= PICKUP_MIN_DROP) return "Collected";
  if (wanted || onHold) return "Collection Required";
  if (newFill >= COLLECTION_REQUIRED_AT) return isSure || oldStatus === "Collection Required" ? "Collection Required" : "Pending";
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
