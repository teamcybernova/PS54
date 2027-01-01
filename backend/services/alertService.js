// Messages for the handler that need attention but have no yes or no.
import { db } from "../database/db.js";
import { AppError } from "../middleware/errorHandler.js";

// since: do nothing if the handler already got the same message after this time.
export function addAlert(kind, { binId = null, driverId = null, details = null, since = null, assignAt = null }) {
  const isKnown = since !== null &&
    db.prepare("SELECT 1 FROM alerts WHERE kind = ? AND binId IS ? AND driverId IS ? AND createdAt >= ?").get(kind, binId, driverId, since);
  if (isKnown) return false;
  db.prepare("INSERT INTO alerts (kind, binId, driverId, details, createdAt, assignAt) VALUES (?, ?, ?, ?, ?, ?)")
    .run(kind, binId, driverId, details && JSON.stringify(details), new Date().toISOString(), assignAt);
  return true;
}

// How many dustbins the driver of an alert still has to collect.
const PENDING = `(SELECT COUNT(*) FROM assignments a JOIN bins b ON b.id = a.binId
  WHERE a.driverId = alerts.driverId AND b.status = 'Collection Required')`;

// msLeft: until the automatic assignment, by the clock of the backend. null: there is none.
const msLeft = ({ assignAt }) => (assignAt === null ? null : Math.max(0, Date.parse(assignAt) - Date.now()));

export const getAlerts = () =>
  db.prepare(
    `SELECT alerts.*, bins.location, drivers.name AS driverName, ${PENDING} AS pending
     FROM alerts LEFT JOIN bins ON bins.id = alerts.binId LEFT JOIN drivers ON drivers.id = alerts.driverId
     WHERE seenAt IS NULL ORDER BY kind = 'driverAway' DESC, number DESC LIMIT 100`
  ).all().map((alert) => ({ ...alert, details: JSON.parse(alert.details), msLeft: msLeft(alert) }));

export function openAlert(kind, driverId) {
  const alert = db.prepare("SELECT number, details, assignAt FROM alerts WHERE kind = ? AND driverId = ? AND seenAt IS NULL").get(kind, driverId);
  return alert && { ...alert, details: JSON.parse(alert.details) };
}
export const changeAlert = (number, details) => db.prepare("UPDATE alerts SET details = ? WHERE number = ?").run(JSON.stringify(details), number);
export const setDeadline = (number, assignAt) => db.prepare("UPDATE alerts SET assignAt = ? WHERE number = ?").run(assignAt, number);

// The drivers whose dustbins nobody assigned in time.
export const expiredDrivers = (kind) =>
  db.prepare("SELECT driverId FROM alerts WHERE kind = ? AND seenAt IS NULL AND assignAt <= ? ORDER BY assignAt").all(kind, new Date().toISOString()).map((row) => row.driverId);

export const closeAlerts = (kind, driverId) =>
  db.prepare("UPDATE alerts SET seenAt = ? WHERE kind = ? AND driverId = ? AND seenAt IS NULL").run(new Date().toISOString(), kind, driverId);

// The alerts that cannot wait. The website asks for them every few seconds.
export const urgentAlerts = () => ({
  numbers: db.prepare("SELECT number FROM alerts WHERE kind = 'driverAway' AND seenAt IS NULL ORDER BY number DESC").all().map((row) => row.number),
});

export function markSeen(number) {
  // A driver is away and dustbins wait: only an assignment or the driver ends that.
  const isPending = db.prepare(`SELECT 1 FROM alerts WHERE number = ? AND kind = 'driverAway' AND seenAt IS NULL AND ${PENDING} > 0`).get(Number(number) || 0);
  if (isPending) throw new AppError(409, "Assign the pending dustbins first.", undefined, "stillPending");
  const { changes } = db.prepare("UPDATE alerts SET seenAt = ? WHERE number = ? AND seenAt IS NULL").run(new Date().toISOString(), Number(number) || 0);
  if (changes === 0) throw new AppError(404, "This message was not found.");
}
