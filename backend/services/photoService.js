// Photos from drivers and citizens. Kept in the database, and shown to the handler only.
import { db } from "../database/db.js";
import { PHOTO_MAX_BYTES, PHOTOS_KEEP_DAYS } from "../config.js";
import { AppError } from "../middleware/errorHandler.js";

// The first bytes say what a file really is, whatever its name claims.
function typeOf(bytes) {
  if (bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return "image/jpeg";
  if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (bytes.toString("latin1", 0, 4) === "RIFF" && bytes.toString("latin1", 8, 12) === "WEBP") return "image/webp";
  return null;
}

// base64: the picture as text, or nothing. Returns its number, or null without a picture.
export function savePhoto(base64) {
  if (base64 === undefined || base64 === null) return null;
  const bytes = typeof base64 === "string" ? Buffer.from(base64, "base64") : Buffer.alloc(0);
  const type = typeOf(bytes);
  if (!type || bytes.length > PHOTO_MAX_BYTES) throw new AppError(400, "The photo must be a JPEG, PNG or WebP picture of 1 MB at most.", undefined, "badPhoto");
  return Number(db.prepare("INSERT INTO photos (type, data, createdAt) VALUES (?, ?, ?)").run(type, bytes, new Date().toISOString()).lastInsertRowid);
}

export function getPhoto(number) {
  const photo = db.prepare("SELECT type, data FROM photos WHERE number = ?").get(Number(number) || 0);
  if (!photo) throw new AppError(404, "This photo was not found.");
  return photo;
}

export const removeOldPhotos = () =>
  db.prepare("DELETE FROM photos WHERE createdAt < ?").run(new Date(Date.now() - PHOTOS_KEEP_DAYS * 86_400_000).toISOString());
