// Fleet dispatch: which driver collects which dustbin, and in what order.
// Only plain functions here (no database), so it can be tested on its own.
// assignmentService.js saves the result.
//
// driver = { id, isOnline, lat, lng }
import { distanceKm } from "../../frontend/src/services/collectionOrder.js";
import { isPoint, orderStops } from "../../frontend/src/services/planRoute.js";

// Each stop a driver already has counts as this many extra km, so that one
// driver does not get every dustbin.
export const STOP_PENALTY_KM = 1.5;
const AREA_RADIUS_KM = 3; // further than this from every dustbin, no area name is shown

const pointOf = (driver) => ({ latitude: driver.lat, longitude: driver.lng });

const fullerFirst = (a, b) => b.fillPercentage - a.fillPercentage || a.id.localeCompare(b.id);

// Shares out the bins between the drivers who are online.
//   1. The fullest bin is given out first.
//   2. It goes to the closest online driver, where every stop a driver already has adds STOP_PENALTY_KM.
//   3. Each driver's stops are put in a short order from where the driver is.
// current: { driverId: [bin, ...] } stops the drivers keep. end: where routes finish (the depot).
// avoid: { binId: driverId } a driver who must not get this bin.
// distance: how far it is from one point to another, in km. Straight lines if left out.
// Returns { routes: { driverId: [binId, ...] }, unassigned: [binId, ...] }.
export function assignRoutesToOnlineDrivers(drivers, bins, { current = {}, end, avoid = {}, distance = distanceKm } = {}) {
  const online = drivers.filter((driver) => driver.isOnline && isPoint(pointOf(driver)));
  const loads = new Map(online.map((driver) => [driver.id, [...(current[driver.id] ?? [])]]));
  const changed = new Set();
  const unassigned = [];

  for (const bin of [...bins].sort(fullerFirst)) {
    const possible = online.filter((driver) => avoid[bin.id] !== driver.id);
    if (possible.length === 0 || !isPoint(bin)) {
      unassigned.push(bin.id);
      continue;
    }
    const cost = (driver) => distance(pointOf(driver), bin) + loads.get(driver.id).length * STOP_PENALTY_KM;
    const best = possible.reduce((a, b) => (cost(b) < cost(a) ? b : a));
    loads.get(best.id).push(bin);
    changed.add(best.id);
  }

  const routes = {};
  for (const driver of online) {
    const stops = loads.get(driver.id);
    const ordered = changed.has(driver.id) ? orderStops(pointOf(driver), stops, end, distance) : stops;
    routes[driver.id] = ordered.map((bin) => bin.id);
  }
  return { routes, unassigned };
}

// The name of the closest dustbin location, or null if none is near.
export function nearestArea(point, bins) {
  let best = null;
  for (const bin of bins.filter(isPoint)) {
    const distance = distanceKm(point, bin);
    if (distance <= AREA_RADIUS_KM && (!best || distance < best.distance)) best = { distance, location: bin.location };
  }
  return best?.location ?? null;
}
