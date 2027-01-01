// Checks incoming data before it reaches the database.
import { AppError } from "./errorHandler.js";
import { ALL_STATUSES, STATUSES, PRIORITIES, WASTE_TYPES } from "../config.js";

const isNumberBetween = (value, min, max) =>
  typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;

// One rule per field: returns a message if the value is wrong.
const rules = {
  id: (v) =>
    (typeof v !== "string" || !/^[A-Za-z0-9-]{1,20}$/.test(v)) &&
    "Use only letters, numbers and dashes (20 characters at most).",
  location: (v) =>
    (typeof v !== "string" || !v.trim() || v.trim().length > 100) &&
    "Enter a location name (100 characters at most).",
  latitude: (v) => !isNumberBetween(v, -90, 90) && "Latitude must be a number from -90 to 90.",
  longitude: (v) => !isNumberBetween(v, -180, 180) && "Longitude must be a number from -180 to 180.",
  fillPercentage: (v) => !isNumberBetween(v, 0, 100) && "Fill percentage must be a number from 0 to 100.",
  sizeL: (v) => !isNumberBetween(v, 10, 20_000) && "The size must be a number from 10 to 20000 litres.",
  wasteType: (v) => !WASTE_TYPES.includes(v) && `The waste type must be one of: ${WASTE_TYPES.join(", ")}.`,
  accuracy: (v) => !isNumberBetween(v, 0, Number.MAX_VALUE) && "Accuracy must be a number of metres, 0 or more.",
  status: (v) => !STATUSES.includes(v) && `Status must be one of: ${STATUSES.join(", ")}.`,
};

// required = fields that must be sent, optional = fields that may be sent.
// Anything else (for example "priority") is ignored.
function validateBody(required, optional = []) {
  return (req, res, next) => {
    const body = req.body ?? {};
    const clean = {};
    const fields = {};

    for (const name of [...required, ...optional]) {
      if (body[name] === undefined) {
        if (required.includes(name)) fields[name] = "This field is required.";
        continue;
      }
      const problem = rules[name](body[name]);
      if (problem) fields[name] = problem;
      else clean[name] = typeof body[name] === "string" ? body[name].trim() : body[name];
    }

    if (Object.keys(fields).length > 0) {
      const summary = Object.entries(fields).map(([name, text]) => `${name}: ${text}`).join(" ");
      throw new AppError(400, summary, fields);
    }
    if (Object.keys(clean).length === 0) {
      throw new AppError(400, "Send at least one field to change.");
    }
    if (clean.id) clean.id = clean.id.toUpperCase();
    req.cleanBody = clean;
    next();
  };
}

export const validateNewBin = validateBody(
  ["location", "latitude", "longitude", "fillPercentage"],
  ["id", "status", "sizeL", "wasteType"]
);
export const validateBinChanges = validateBody(
  [],
  ["location", "latitude", "longitude", "fillPercentage", "status", "sizeL", "wasteType"]
);
export const validateFill = validateBody(["fillPercentage"]);
export const validateStatus = validateBody(["status"]);
export const validateLocation = validateBody(["latitude", "longitude"], ["accuracy"]);

// The GPS position is optional here: a device without GPS can still be used.
export function readPoint(req, res, next) {
  const { latitude, longitude } = req.body ?? {};
  if (latitude === undefined && longitude === undefined) return next();
  if (rules.latitude(latitude) || rules.longitude(longitude)) throw new AppError(400, "The position is not valid.");
  req.point = { latitude, longitude };
  next();
}

const MAX_POINTS = 60;
export function validatePoints(req, res, next) {
  const { points } = req.body ?? {};
  const isGood = (point) => !rules.latitude(point?.latitude) && !rules.longitude(point?.longitude);
  if (!Array.isArray(points) || points.length < 2 || points.length > MAX_POINTS || !points.every(isGood)) {
    throw new AppError(400, `Send 2 to ${MAX_POINTS} points with latitude and longitude.`);
  }
  req.points = points.map(({ latitude, longitude }) => ({ latitude, longitude }));
  next();
}

export function validateDeviceId(req, res, next) {
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(req.params.deviceId)) {
    throw new AppError(400, "The device ID must be a UUID.");
  }
  next();
}

export function validateFilters(req, res, next) {
  const { priority, status } = req.query;
  if (priority !== undefined && !PRIORITIES.includes(priority)) {
    throw new AppError(400, `Priority must be one of: ${PRIORITIES.join(", ")}.`);
  }
  if (status !== undefined && !ALL_STATUSES.includes(status)) {
    throw new AppError(400, `Status must be one of: ${ALL_STATUSES.join(", ")}.`);
  }
  next();
}
