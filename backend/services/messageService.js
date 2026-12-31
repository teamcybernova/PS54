// Messages for one driver, shown in their app until they close them.
import { db } from "../database/db.js";
import { AppError } from "../middleware/errorHandler.js";

const now = () => new Date().toISOString();

export const addMessage = (driverId, kind, details) =>
  db.prepare("INSERT INTO driverMessages (driverId, kind, details, createdAt) VALUES (?, ?, ?, ?)").run(driverId, kind, JSON.stringify(details), now());

export const messagesOf = (driverId) =>
  db.prepare("SELECT number, kind, details, createdAt FROM driverMessages WHERE driverId = ? AND seenAt IS NULL ORDER BY number DESC LIMIT 5")
    .all(driverId).map((message) => ({ ...message, details: JSON.parse(message.details) }));

export function closeMessage(driverId, number) {
  const { changes } = db.prepare("UPDATE driverMessages SET seenAt = ? WHERE number = ? AND driverId = ? AND seenAt IS NULL").run(now(), Number(number) || 0, driverId);
  if (changes === 0) throw new AppError(404, "This message was not found.");
}

// The driver goes on: what was said about the stops they lost is old news.
export const forgetLostStops = (driverId) =>
  db.prepare("UPDATE driverMessages SET seenAt = ? WHERE driverId = ? AND kind = 'handoverOut' AND seenAt IS NULL").run(now(), driverId);
