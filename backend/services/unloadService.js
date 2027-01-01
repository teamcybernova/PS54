// The dumping site log: one row for each time a truck was emptied. The plate, the names and the types of waste
// are kept as they were. GPS at the site confirms it, or the handler.
import { db } from "../database/db.js";
import { DUMP_SITES, WASTE_TYPES } from "../config.js";
import { distanceKm } from "../../frontend/src/services/collectionOrder.js";
import { AppError } from "../middleware/errorHandler.js";

const round = (litres) => Math.round(litres * 10) / 10;
const read = (row) => ({ ...row, types: JSON.parse(row.types) });
const waitingRow = (truckId) => db.prepare("SELECT number FROM unloads WHERE truckId = ? AND confirmedAt IS NULL ORDER BY number DESC LIMIT 1").get(truckId);

// The site where this point is, or undefined.
export const siteAt = (point, metres) => DUMP_SITES.find((site) => distanceKm(point, site) * 1000 <= metres);

// What was collected with this truck in a time, by type of waste. Litres that no dustbin explains are "unknown",
// for example after the driver said that the truck is fuller than calculated.
function typesIn(truckId, after, until, litres) {
  const rows = db.prepare(
    `SELECT wasteType, SUM(removedL) AS litres FROM verifications JOIN bins ON bins.id = binId
     WHERE truckId = ? AND startedAt > ? AND startedAt <= ? GROUP BY wasteType`
  ).all(truckId, after ?? "", until);
  const types = Object.fromEntries(rows.filter((row) => round(row.litres) > 0).map((row) => [row.wasteType, round(row.litres)]));
  const rest = round(litres - Object.values(types).reduce((sum, value) => sum + value, 0));
  return rest >= 1 ? { ...types, unknown: rest } : types;
}

// truck: as it was before it was emptied. confirmedBy: "gps", the handler's username, or null while the handler
// must still confirm.
export function saveUnload(truck, driverId, { at, litres, site = DUMP_SITES[0], confirmedBy = null }) {
  const open = waitingRow(truck.id);
  // The handler confirms what the driver said then. Waste that was verified since is already in it.
  if (open && confirmedBy && confirmedBy !== "gps") {
    db.prepare("UPDATE unloads SET confirmedAt = ?, confirmedBy = ? WHERE number = ?").run(new Date().toISOString(), confirmedBy, open.number);
    return;
  }
  const hasChecks = db.prepare("SELECT 1 FROM verifications WHERE truckId = ? AND state IN ('waiting', 'review', 'partly')").get(truck.id);
  if (!open && litres === 0 && !hasChecks) return; // the button was pressed again
  const types = JSON.stringify(typesIn(truck.id, truck.unloadedAt, at, litres));
  const confirmedAt = confirmedBy && new Date().toISOString();
  if (open) {
    db.prepare("UPDATE unloads SET at = ?, litres = ?, types = ?, site = ?, confirmedAt = ?, confirmedBy = ? WHERE number = ?").run(at, round(litres), types, site.name, confirmedAt, confirmedBy, open.number);
    return;
  }
  const name = db.prepare("SELECT name FROM drivers WHERE id = ?").get(driverId ?? "")?.name ?? null;
  db.prepare("INSERT INTO unloads (truckId, plate, driverName, site, types, litres, at, confirmedAt, confirmedBy) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .run(truck.id, truck.plate, name, site.name, types, round(litres), at, confirmedAt, confirmedBy);
}

// A stop was verified only after the truck was emptied: its waste belongs to that unloading.
export function addToUnload(truckId, { startedAt, binId }, litres) {
  const row = db.prepare("SELECT * FROM unloads WHERE truckId = ? AND at >= ? ORDER BY at LIMIT 1").get(truckId, startedAt);
  if (!row) return;
  const { wasteType } = db.prepare("SELECT wasteType FROM bins WHERE id = ?").get(binId);
  const types = JSON.parse(row.types);
  types[wasteType] = round((types[wasteType] ?? 0) + litres);
  db.prepare("UPDATE unloads SET litres = ROUND(litres + ?, 1), types = ? WHERE number = ?").run(litres, JSON.stringify(types), row.number);
}

const midnight = (date, plusDays = 0) => {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(year, month - 1, day + plusDays).toISOString();
};
function checkDate(date, name) {
  if (date && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date)))) throw new AppError(400, `${name} must be a date like 2026-12-31.`);
  return date || null;
}

// An empty filter means: everything. With a type, only the litres of that type are added up.
export function getUnloads({ from, to, truck, driver, site, type, state } = {}) {
  if (type && ![...WASTE_TYPES, "unknown"].includes(type)) throw new AppError(400, `type must be one of: ${WASTE_TYPES.join(", ")}.`);
  if (state && !["waiting", "confirmed"].includes(state)) throw new AppError(400, "state must be waiting or confirmed.");
  const [first, last] = [checkDate(from, "from"), checkDate(to, "to")];
  const rows = db.prepare(
    `SELECT number, plate, driverName, site, types, litres, at, confirmedAt, confirmedBy FROM unloads
     WHERE (:from IS NULL OR at >= :from) AND (:to IS NULL OR at < :to) AND (:truck IS NULL OR plate = :truck) AND (:driver IS NULL OR driverName = :driver)
       AND (:site IS NULL OR site = :site) AND (:state IS NULL OR (confirmedAt IS NULL) = (:state = 'waiting'))
     ORDER BY at DESC, number DESC`
  ).all({
    from: first && midnight(first), to: last && midnight(last, 1), truck: truck || null, driver: driver || null, site: site || null, state: state || null,
  }).map(read).filter((row) => !type || row.types[type] > 0);
  const choices = (column) => db.prepare(`SELECT DISTINCT ${column} AS value FROM unloads WHERE ${column} IS NOT NULL ORDER BY value`).all().map((row) => row.value);
  return {
    items: rows.slice(0, 300), count: rows.length, litres: round(rows.reduce((sum, row) => sum + (type ? row.types[type] : row.litres), 0)),
    options: { trucks: choices("plate"), drivers: choices("driverName"), sites: choices("site") },
  };
}
