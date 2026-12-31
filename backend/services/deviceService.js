// REAL SENSORS. An ESP32 with an ultrasonic sensor under the lid sends the distance to the waste.
// A dustbin with a row in "devices" is real: the simulator never changes it.
import crypto from "node:crypto";
import { db, inTransaction } from "../database/db.js";
import { AppError } from "../middleware/errorHandler.js";
import { getBin, updateBin } from "./binService.js";
import { addReading } from "./readingService.js";
import { runChecks } from "./verificationService.js";
import { withinLimit } from "./limitService.js";
import {
  SENSOR_MIN_CM, SENSOR_MAX_CM, SENSOR_MIN_RANGE_CM, SENSOR_TOLERANCE_CM, SENSOR_JUMP, SENSOR_CONFIRM_WITHIN,
  SENSOR_OFFLINE_MINUTES, INGEST_MIN_SECONDS, INGEST_WRONG_KEYS,
} from "../config.js";

const now = () => new Date().toISOString();
const hashKey = (key) => crypto.createHash("sha256").update(key).digest("hex");
const newKey = () => crypto.randomBytes(24).toString("base64url");
const deviceOf = (binId) => db.prepare("SELECT * FROM devices WHERE binId = ?").get(binId);

function getDevice(binId) {
  const bin = getBin(binId);
  return deviceOf(bin.id) ?? (() => { throw new AppError(404, `Dustbin ${bin.id} has no real sensor.`); })();
}

// ---- What the handler sees ----

const isFresh = (time) => time !== null && Date.now() - Date.parse(time) < SENSOR_OFFLINE_MINUTES * 60_000;

// "waiting": never sent anything. "faulty": it sends, but nothing that can be used.
function stateOf({ lastContactAt, lastReadingAt }) {
  if (lastContactAt === null) return "waiting";
  if (!isFresh(lastContactAt)) return "offline";
  return isFresh(lastReadingAt) ? "online" : "faulty";
}

// Adds { sensor } to a dustbin. The key and its hash are never sent.
export function describeSensor(binId) {
  const device = deviceOf(binId);
  if (!device) return { type: "simulated", state: "online" };
  const { emptyCm, fullCm, lastContactAt, lastReadingAt } = device;
  return { type: "real", state: stateOf(device), emptyCm, fullCm, lastContactAt, lastReadingAt };
}

// ---- Connecting ----

// Connects a sensor, or changes the distances of one. The key is only in the answer to the
// first call: afterwards nobody can read it, just as with passwords.
export function saveDevice(binId, { emptyCm, fullCm }) {
  const inRange = (value) => typeof value === "number" && value >= SENSOR_MIN_CM && value <= SENSOR_MAX_CM;
  if (!inRange(emptyCm) || !inRange(fullCm) || emptyCm - fullCm < SENSOR_MIN_RANGE_CM) {
    throw new AppError(
      400, `Enter distances from ${SENSOR_MIN_CM} to ${SENSOR_MAX_CM} cm. "Empty" must be at least ${SENSOR_MIN_RANGE_CM} cm more than "full".`,
      undefined, "badDistances"
    );
  }
  const { id } = getBin(binId);
  if (deviceOf(id)) {
    db.prepare("UPDATE devices SET emptyCm = ?, fullCm = ? WHERE binId = ?").run(emptyCm, fullCm, id);
    return { sensor: describeSensor(id) };
  }
  const key = newKey();
  db.prepare("INSERT INTO devices (binId, keyHash, emptyCm, fullCm, createdAt) VALUES (?, ?, ?, ?, ?)").run(id, hashKey(key), emptyCm, fullCm, now());
  return { key, sensor: describeSensor(id) };
}

export function changeKey(binId) {
  const { binId: id } = getDevice(binId);
  const key = newKey();
  db.prepare("UPDATE devices SET keyHash = ? WHERE binId = ?").run(hashKey(key), id);
  return { key };
}

export const removeDevice = (binId) => db.prepare("DELETE FROM devices WHERE binId = ?").run(getDevice(binId).binId);

// ---- Readings from the device ----

// Farther than empty (with some tolerance) or closer than the sensor can measure is impossible.
function levelOf(distanceCm, { emptyCm, fullCm }) {
  if (distanceCm < SENSOR_MIN_CM || distanceCm > emptyCm + SENSOR_TOLERANCE_CM) return null;
  const level = ((emptyCm - distanceCm) / (emptyCm - fullCm)) * 100;
  return Math.round(Math.min(100, Math.max(0, level)) * 10) / 10;
}

// key: from the X-Device-Key header. It also says which dustbin this is.
// distanceCm is null when the sensor heard no echo.
export function saveMeasurement(key, distanceCm, address) {
  const device = typeof key === "string" && db.prepare("SELECT * FROM devices WHERE keyHash = ?").get(hashKey(key));
  if (!device) {
    if (!withinLimit(`device ${address}`, INGEST_WRONG_KEYS, 15)) throw new AppError(429, "Too many wrong keys. Try again in 15 minutes.");
    throw new AppError(401, "The device key is wrong.");
  }
  if (distanceCm !== null && !Number.isFinite(distanceCm)) throw new AppError(400, "distanceCm must be a number or null.");
  if (device.lastContactAt && Date.now() - Date.parse(device.lastContactAt) < INGEST_MIN_SECONDS * 1000) {
    throw new AppError(429, `Send one reading every ${INGEST_MIN_SECONDS} seconds at most.`);
  }

  const answer = inTransaction(() => {
    const { binId } = device;
    const level = distanceCm === null ? null : levelOf(distanceCm, device);
    const last = db.prepare("SELECT number, level, reason FROM readings WHERE binId = ? AND source = 'sensor' ORDER BY number DESC LIMIT 1").get(binId);
    const usual = db.prepare("SELECT level FROM readings WHERE binId = ? AND source = 'sensor' AND accepted = 1 AND at >= ? ORDER BY number DESC LIMIT 1").get(binId, device.createdAt);
    db.prepare("UPDATE devices SET lastContactAt = ? WHERE binId = ?").run(now(), binId);

    const refuse = (reason) => {
      addReading(binId, level, "sensor", { distanceCm, reason });
      return { accepted: false, reason, level };
    };
    if (distanceCm === null) return refuse("noEcho");
    if (level === null) return refuse("outOfRange");

    // One strange level can be a hand or a bag in front of the sensor. Only when the next reading
    // says the same is it a real change, for example an emptied dustbin.
    if (usual && Math.abs(level - usual.level) > SENSOR_JUMP) {
      const confirmed = last.reason === "jump" && Math.abs(level - last.level) <= SENSOR_CONFIRM_WITHIN;
      if (!confirmed) return refuse("jump");
      db.prepare("UPDATE readings SET accepted = 1, reason = NULL WHERE number = ?").run(last.number);
    }
    db.prepare("UPDATE devices SET lastReadingAt = ? WHERE binId = ?").run(now(), binId);
    updateBin(binId, { fillPercentage: level }, { source: "sensor", distanceCm });
    return { accepted: true, level };
  });
  runChecks(); // this may be the third reading that a stop waits for
  return answer;
}
