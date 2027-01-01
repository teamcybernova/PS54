// Small helpers to read the fleet that the backend sends:
// { trucks: [{ id, plate }], drivers: [{ id, name, assignedTruckId, isOnline, lat, lng, ... }],
//   routes: { [driverId]: { stops: [binId, ...], done: [binId, ...] } } }  // stops are in visit order
// The backend decides who collects what (backend/services/dispatch.js).
import { distanceKm } from "../services/collectionOrder.js";

export const pointOf = (driver) => ({ latitude: driver.lat, longitude: driver.lng });
export const routeOf = (fleet, driverId) => fleet.routes[driverId] ?? { stops: [], done: [] };
export const driverOfTruck = (fleet, truckId) => fleet.drivers.find((driver) => driver.assignedTruckId === truckId);

// The newest sign of a driver: a call of their app, or a position.
export const lastSeen = ({ heartbeatAt, lastSeenAt }) => (heartbeatAt > lastSeenAt ? heartbeatAt : lastSeenAt);

// A, B ... Z, AA, AB ...
const letterOf = (index) => (index < 26 ? "" : letterOf(Math.floor(index / 26) - 1)) + String.fromCharCode(65 + (index % 26));

// For the live map: drivers on duty, and the others only while they still have stops.
export const onLiveMap = (fleet, bins) =>
  fleet.drivers
    .map((driver) => ({ driver, stops: routeOf(fleet, driver.id).stops.map((id) => bins.find((bin) => bin.id === id)).filter(Boolean) }))
    .filter(({ driver, stops }) => driver.isOnline || stops.length > 0)
    .map((item, index) => ({ ...item, letter: letterOf(index) }));

// The open alerts about drivers who are away with dustbins to collect.
export const awayAlerts = (reviews) => reviews?.alerts.filter((alert) => alert.kind === "driverAway") ?? [];

const isPending = (bin) => bin.status === "Collection Required";

// The dustbins of a driver: the pending ones fullest first, then those that are being checked and cannot move.
export function stopsToAssign(fleet, bins, driverId) {
  const { stops } = routeOf(fleet, driverId);
  return bins
    .filter((bin) => stops.includes(bin.id))
    .sort((a, b) => isPending(b) - isPending(a) || b.fillPercentage - a.fillPercentage || a.id.localeCompare(b.id));
}

// The other drivers on duty, closest first: km to the nearest of these stops, and the free litres in the truck.
// The ones without a connection come last: they cannot get stops now.
export function receiversFor(fleet, stops, driverId) {
  const places = stops.filter(isPending);
  return fleet.drivers
    .filter((driver) => driver.isOnline && driver.id !== driverId)
    .map((driver) => ({
      driver,
      km: places.length > 0 ? Math.min(...places.map((bin) => distanceKm(pointOf(driver), bin))) : null,
      freeL: Math.max(0, Math.round(driver.load.limitL - driver.load.collectedL - driver.load.assignedL)),
    }))
    .sort((a, b) => Boolean(a.driver.isSilent) - Boolean(b.driver.isSilent) || a.km - b.km);
}

// The sum for LoadChange.jsx in whole litres, and the share of the usable capacity in percent.
export function sumOf({ limitL, collectedL, assignedL, newL = 0 }) {
  const total = Math.round(collectedL + assignedL + newL);
  // The parts are rounded so that they still add up to the total.
  const a = Math.round(collectedL);
  const b = Math.round(collectedL + assignedL) - a;
  return { a, b, c: total - a - b, total, percent: Math.round(((collectedL + assignedL + newL) / limitL) * 100), limitL: Math.round(limitL) };
}

// Dustbins that need collection and are on nobody's route, fullest first.
export function waitingBins(fleet, bins) {
  const taken = new Set(Object.values(fleet.routes).flatMap((route) => route.stops));
  return bins
    .filter((bin) => bin.status === "Collection Required" && !taken.has(bin.id))
    .sort((a, b) => b.fillPercentage - a.fillPercentage || a.id.localeCompare(b.id));
}
