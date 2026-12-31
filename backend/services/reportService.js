// The savings estimate and the summary of one day.
import { db } from "../database/db.js";
import { DEPOT } from "../config.js";
import { AppError } from "../middleware/errorHandler.js";
import { isPoint, orderStops, routeLength } from "../../frontend/src/services/planRoute.js";
import { logDecision } from "./decisionLog.js";
import { isOverdue } from "./overdueService.js";
import { travel } from "./roadService.js";
import { getSetting } from "./settingsService.js";

const round = (value) => Math.round(value * 10) / 10;

// Days are days of the computer that runs the backend.
const dayOf = (time) => {
  const date = new Date(time);
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
};
const startOfDay = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());

// Estimate: the way that the drivers took (depot, their stops in order, depot) against a fixed route
// that visits every dustbin once a day. Only days on which something was collected are compared.
export function getSavings(days) {
  let isRoad = true;
  const distance = (from, to) => {
    const way = travel(from, to);
    isRoad &&= way.isRoad;
    return way.km;
  };
  const since = startOfDay(new Date());
  since.setDate(since.getDate() - days + 1);

  const stops = db.prepare(
    `SELECT driverId, completedAt AS at, COALESCE(lat, latitude) AS latitude, COALESCE(lng, longitude) AS longitude
     FROM completedStops LEFT JOIN bins ON bins.id = binId WHERE completedAt >= ?`
  ).all(since.toISOString()).filter(isPoint);
  const unloads = db.prepare("SELECT driverId, at FROM decisions WHERE result = 'unloaded' AND at >= ?").all(since.toISOString());

  const tours = {}; // driver and day -> places in the order of time
  for (const place of [...stops, ...unloads.map((unload) => ({ ...unload, ...DEPOT }))].sort((a, b) => a.at.localeCompare(b.at))) {
    (tours[`${place.driverId} ${dayOf(place.at)}`] ??= []).push(place);
  }
  const same = (a, b) => (a.latitude === b.latitude && a.longitude === b.longitude ? 0 : distance(a, b));
  const dynamicKm = round(Object.values(tours).reduce((sum, places) => sum + routeLength(DEPOT, places, DEPOT, same), 0));

  const bins = db.prepare("SELECT latitude, longitude FROM bins").all().filter(isPoint);
  const fixedKmPerDay = round(routeLength(DEPOT, orderStops(DEPOT, bins, DEPOT, distance), DEPOT, distance));
  const activeDays = new Set(stops.map((stop) => dayOf(stop.at))).size;
  const fixedKm = round(fixedKmPerDay * activeDays);
  const savedKm = round(fixedKm - dynamicKm);

  const [kmPerLitre, fuelPrice] = [getSetting("kmPerLitre"), getSetting("fuelPrice")];
  const litres = (km) => round(km / kmPerLitre);
  const cost = (km) => Math.round((km / kmPerLitre) * fuelPrice);
  return {
    days, activeDays, bins: bins.length, fixedKmPerDay, isRoad, kmPerLitre, fuelPrice,
    dynamicKm, fixedKm, savedKm, dynamicLitres: litres(dynamicKm), fixedLitres: litres(fixedKm), savedLitres: litres(savedKm),
    dynamicCost: cost(dynamicKm), fixedCost: cost(fixedKm), savedCost: cost(savedKm),
  };
}

// date: "2026-12-31", or nothing for today.
export function getDay(date = dayOf(Date.now())) {
  const start = new Date(`${date}T00:00:00`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(start.getTime()) || dayOf(start) !== date) throw new AppError(400, "date must look like 2026-12-31.");
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  const range = [start.toISOString(), end.toISOString()];

  const all = db.prepare("SELECT binId, location, driverName, result, reason, at FROM decisions WHERE at >= ? AND at < ? ORDER BY number").all(...range);
  const pick = (matches) => all.filter(matches).map(({ result, reason, ...item }) => item);
  const collections = db.prepare("SELECT binId, collectedAt FROM collections WHERE collectedAt >= ? AND collectedAt < ?").all(...range);
  return {
    date,
    collected: pick(({ result, reason }) => ["verified", "approved"].includes(result) && reason !== "partly"),
    partial: pick(({ result }) => result === "partly"),
    rejected: pick(({ result }) => result === "rejected"),
    // Overdue on this day, and not collected after that.
    missed: pick(({ result, binId, at }) => result === "overdue" && !collections.some((item) => item.binId === binId && item.collectedAt >= at)),
  };
}

// Writes down once a day that a dustbin is overdue. Called by the clock.
export function noticeOverdue() {
  const today = startOfDay(new Date()).toISOString();
  for (const bin of db.prepare("SELECT * FROM bins WHERE priority = 'High'").all().filter(isOverdue)) {
    const since = bin.highSince > today ? bin.highSince : today;
    if (db.prepare("SELECT 1 FROM decisions WHERE binId = ? AND result = 'overdue' AND at >= ?").get(bin.id, since)) continue;
    const owner = db.prepare("SELECT driverId FROM assignments WHERE binId = ?").get(bin.id);
    logDecision({ binId: bin.id, driverId: owner?.driverId, result: "overdue", level: null, baseline: bin.fillPercentage, actor: "system" });
  }
}
