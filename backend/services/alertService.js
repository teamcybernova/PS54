// Messages for the handler that need attention but have no yes or no.
import { db } from "../database/db.js";
import { AppError } from "../middleware/errorHandler.js";

// since: do nothing if the handler already got the same message after this time.
export function addAlert(kind, { binId = null, driverId = null, details = null, since = null }) {
  const isKnown = since !== null &&
    db.prepare("SELECT 1 FROM alerts WHERE kind = ? AND binId IS ? AND driverId IS ? AND createdAt >= ?").get(kind, binId, driverId, since);
  if (isKnown) return false;
  db.prepare("INSERT INTO alerts (kind, binId, driverId, details, createdAt) VALUES (?, ?, ?, ?, ?)")
    .run(kind, binId, driverId, details && JSON.stringify(details), new Date().toISOString());
  return true;
}

// A failed handover is no longer news when somebody else has the dustbin.
export const getAlerts = () =>
  db.prepare(
    `SELECT alerts.*, bins.location, drivers.name AS driverName
     FROM alerts LEFT JOIN bins ON bins.id = alerts.binId LEFT JOIN drivers ON drivers.id = alerts.driverId
     WHERE seenAt IS NULL AND (kind <> 'handoverFailed' OR EXISTS
       (SELECT 1 FROM assignments a WHERE a.binId = alerts.binId AND a.driverId = alerts.driverId))
     ORDER BY number DESC LIMIT 100`
  ).all().map((alert) => ({ ...alert, details: JSON.parse(alert.details) }));

export const closeAlerts = (kind, driverId) =>
  db.prepare("UPDATE alerts SET seenAt = ? WHERE kind = ? AND driverId = ? AND seenAt IS NULL").run(new Date().toISOString(), kind, driverId);

// The newest message that cannot wait, or 0. The website asks for it every few seconds.
export const urgentAlert = () =>
  db.prepare("SELECT COALESCE(MAX(number), 0) AS number FROM alerts WHERE kind = 'cantContinue' AND seenAt IS NULL").get();

export function markSeen(number) {
  const { changes } = db.prepare("UPDATE alerts SET seenAt = ? WHERE number = ? AND seenAt IS NULL").run(new Date().toISOString(), Number(number) || 0);
  if (changes === 0) throw new AppError(404, "This message was not found.");
}
