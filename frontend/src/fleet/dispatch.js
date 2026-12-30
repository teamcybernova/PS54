// Fleet dispatch: which driver collects which dustbin, and in what order.
// Only plain functions here (no React, no storage), so it can be tested on its own.
//
// fleet = {
//   trucks:  [{ id, plate }],
//   drivers: [{ id, name, assignedTruckId, isOnline, lat, lng, area, lastSeenAt }],
//   routes:  { [driverId]: { stops: [binId, ...], done: [binId, ...] } },  // stops are in visit order
//   gpsDriverId: the one driver who follows this device's GPS, or null
// }
import { distanceKm } from "../services/collectionOrder.js";
import { isPoint, orderStops } from "../services/planRoute.js";

export { distanceKm as haversineKm };

// Each stop a driver already has counts as this many extra km, so that one
// driver does not get every dustbin.
export const STOP_PENALTY_KM = 1.5;
const AREA_RADIUS_KM = 3; // further than this from every dustbin, no area name is shown

// The 15 sample dustbins (same as backend/database/sampleBins.js; a test compares them).
// Live fill levels come from the backend. These only give the sample drivers a place.
export const SEED_DUSTBINS = [
  ["B001", "Byculla Station", 18.9767, 72.8331], ["B002", "Nagpada Junction", 18.9685, 72.8275],
  ["B003", "Crawford Market", 18.9472, 72.8345], ["B004", "Mumbai Central", 18.9696, 72.8194],
  ["B005", "Dadar Station", 19.0186, 72.8446], ["B006", "CSMT", 18.9398, 72.8355],
  ["B007", "Lalbaug", 18.9915, 72.837], ["B008", "Worli Naka", 18.9985, 72.8174],
  ["B009", "Mazgaon", 18.967, 72.8447], ["B010", "Rani Baug", 18.979, 72.8355],
  ["B011", "Haji Ali", 18.9777, 72.8106], ["B012", "Girgaon Chowpatty", 18.9548, 72.814],
  ["B013", "Parel", 18.995, 72.84], ["B014", "Bhendi Bazaar", 18.959, 72.83],
  ["B015", "Crawford Market", 18.9476, 72.8339],
].map(([id, location, latitude, longitude]) => ({ id, location, latitude, longitude }));

// SIMULATED DATA: invented drivers and number plates.
export function createSampleFleet(now = new Date().toISOString()) {
  const driver = (id, name, assignedTruckId, isOnline, binId) => {
    const place = SEED_DUSTBINS.find((bin) => bin.id === binId);
    return { id, name, assignedTruckId, isOnline, lat: place.latitude, lng: place.longitude, area: place.location, lastSeenAt: now };
  };
  return {
    trucks: [
      { id: "T1", plate: "MH-01-DEMO-1" }, { id: "T2", plate: "MH-01-DEMO-2" },
      { id: "T3", plate: "MH-01-DEMO-3" }, { id: "T4", plate: "MH-01-DEMO-4" },
    ],
    drivers: [
      driver("D1", "Asha Patil", "T1", true, "B013"),
      driver("D2", "Ravi Shinde", "T2", true, "B014"),
      driver("D3", "Imran Shaikh", "T3", false, "B011"),
      driver("D4", "Neha More", null, false, "B001"),
    ],
    routes: {},
    gpsDriverId: null,
  };
}

export const pointOf = (driver) => ({ latitude: driver.lat, longitude: driver.lng });
export const routeOf = (fleet, driverId) => fleet.routes[driverId] ?? { stops: [], done: [] };
export const needsCollection = (bin) => bin.status === "Collection Required";

// Dustbins that need collection and are on nobody's route, fullest first.
export function unassignedBins(fleet, bins) {
  const taken = new Set(Object.values(fleet.routes).flatMap((route) => route.stops));
  return bins.filter((bin) => needsCollection(bin) && !taken.has(bin.id)).sort(fullerFirst);
}

const fullerFirst = (a, b) => b.fillPercentage - a.fillPercentage || a.id.localeCompare(b.id);

// Shares out the bins between the drivers who are online.
//   1. The fullest bin is given out first.
//   2. It goes to the closest online driver, where every stop a driver already has adds STOP_PENALTY_KM.
//   3. Each driver's stops are put in a short order from where the driver is.
// current: { driverId: [bin, ...] } stops the drivers keep. end: where routes finish (the depot).
// Returns { routes: { driverId: [binId, ...] }, unassigned: [binId, ...] }.
export function assignRoutesToOnlineDrivers(drivers, bins, { current = {}, end } = {}) {
  const online = drivers.filter((driver) => driver.isOnline && isPoint(pointOf(driver)));
  const loads = new Map(online.map((driver) => [driver.id, [...(current[driver.id] ?? [])]]));
  const changed = new Set();
  const unassigned = [];

  for (const bin of [...bins].sort(fullerFirst)) {
    if (online.length === 0 || !isPoint(bin)) {
      unassigned.push(bin.id);
      continue;
    }
    const cost = (driver) => distanceKm(pointOf(driver), bin) + loads.get(driver.id).length * STOP_PENALTY_KM;
    const best = online.reduce((a, b) => (cost(b) < cost(a) ? b : a));
    loads.get(best.id).push(bin);
    changed.add(best.id);
  }

  const routes = {};
  for (const driver of online) {
    const stops = loads.get(driver.id);
    const ordered = changed.has(driver.id) ? orderStops(pointOf(driver), stops, end) : stops;
    routes[driver.id] = ordered.map((bin) => bin.id);
  }
  return { routes, unassigned };
}

// Puts new stops into the fleet and keeps what each driver has already done.
function withStops(fleet, stopsByDriver) {
  const routes = {};
  for (const driver of fleet.drivers) {
    routes[driver.id] = { stops: stopsByDriver[driver.id] ?? [], done: routeOf(fleet, driver.id).done };
  }
  return { ...fleet, routes };
}

// Brings the routes up to date with the newest dustbin data:
//   - a stop that was emptied (here, on another page or by a sensor) counts as completed
//   - a deleted or cancelled stop is removed
//   - new full dustbins are given to online drivers; the other stops stay where they are
// Returns the same object if nothing changed.
export function syncRoutes(fleet, bins, { depot, collectAt = 76, now = new Date().toISOString() } = {}) {
  const byId = new Map(bins.map((bin) => [bin.id, bin]));
  let changed = false;
  let next = fleet;

  for (const { id, isOnline } of fleet.drivers) {
    const route = routeOf(fleet, id);
    if (route.stops.length === 0) continue;
    const stops = [];
    const collected = [];
    for (const binId of route.stops) {
      const bin = byId.get(binId);
      if (bin && needsCollection(bin) && isOnline) stops.push(binId);
      else if (bin && (bin.status === "Collected" || bin.fillPercentage < collectAt)) collected.push(bin);
    }
    if (stops.length === route.stops.length) continue;
    changed = true;
    next = { ...next, routes: { ...next.routes, [id]: { stops, done: [...route.done, ...collected.map((bin) => bin.id)] } } };
    // Without GPS, the last collected dustbin is the best guess of where the driver is.
    const last = collected.at(-1);
    if (last && isPoint(last) && id !== fleet.gpsDriverId) next = heartbeat(next, id, last, last.location, now);
  }

  const waiting = unassignedBins(next, bins).filter(isPoint);
  if (waiting.length > 0 && next.drivers.some((driver) => driver.isOnline)) {
    changed = true;
    // A driver who finished everything starts a new trip, so progress starts at 0 again.
    const idle = next.drivers.filter((driver) => driver.isOnline && routeOf(next, driver.id).stops.length === 0).map((d) => d.id);
    const assigned = assign(next, waiting, byId, depot);
    for (const id of idle) if (assigned.routes[id].stops.length > 0) assigned.routes[id].done = [];
    next = assigned;
  }
  return changed ? next : fleet;
}

function assign(fleet, pool, byId, depot) {
  const current = Object.fromEntries(
    fleet.drivers.map(({ id }) => [id, routeOf(fleet, id).stops.map((binId) => byId.get(binId)).filter(Boolean)])
  );
  return withStops(fleet, assignRoutesToOnlineDrivers(fleet.drivers, pool, { current, end: depot }).routes);
}

const change = (list, id, values) => list.map((item) => (item.id === id ? { ...item, ...values } : item));

// Switches a driver Online or Offline and shares the unfinished stops out again.
//   Offline: only this driver's unfinished stops move, so nobody else's route is mixed up.
//   Online:  all unfinished stops are shared out again, so the new driver gets a fair part.
// point is this device's GPS position, if there is one.
export function setDuty(fleet, driverId, isOnline, bins, { depot, point, now = new Date().toISOString() } = {}) {
  const driver = fleet.drivers.find((item) => item.id === driverId);
  if (!driver || driver.isOnline === isOnline) return { fleet };
  if (isOnline && !driver.assignedTruckId) return { fleet, error: "needsTruck" };

  let next = { ...fleet, drivers: change(fleet.drivers, driverId, { isOnline, lastSeenAt: now }) };
  if (isOnline && next.gpsDriverId === null) next.gpsDriverId = driverId;
  if (!isOnline && next.gpsDriverId === driverId) next.gpsDriverId = null;
  if (isOnline && next.gpsDriverId === driverId && point) next = heartbeat(next, driverId, point, nearestArea(point, bins), now);

  const keep = isOnline ? {} : Object.fromEntries(
    next.drivers.filter((item) => item.id !== driverId).map((item) => [item.id, routeOf(next, item.id).stops])
  );
  next = withStops(next, keep);
  const byId = new Map(bins.map((bin) => [bin.id, bin]));
  return { fleet: assign(next, unassignedBins(next, bins).filter(isPoint), byId, depot) };
}

// Saves where a driver is now.
export const heartbeat = (fleet, driverId, point, area, now = new Date().toISOString()) => ({
  ...fleet,
  drivers: change(fleet.drivers, driverId, { lat: point.latitude, lng: point.longitude, area, lastSeenAt: now }),
});

// The name of the closest dustbin location, or null if none is near.
export function nearestArea(point, bins) {
  let best = null;
  for (const bin of bins.filter(isPoint)) {
    const distance = distanceKm(point, bin);
    if (distance <= AREA_RADIUS_KM && (!best || distance < best.distance)) best = { distance, location: bin.location };
  }
  return best?.location ?? null;
}

// T1, T2 ... the next free number.
const nextId = (letter, list) => letter + (Math.max(0, ...list.map((item) => Number(item.id.slice(1)) || 0)) + 1);

export function addTruck(fleet, plateText) {
  const plate = plateText.trim().toUpperCase();
  if (!plate) return { fleet, error: "needsPlate" };
  const plain = (text) => text.replace(/[^A-Z0-9]/g, "");
  if (fleet.trucks.some((truck) => plain(truck.plate) === plain(plate))) return { fleet, error: "plateUsed" };
  return { fleet: { ...fleet, trucks: [...fleet.trucks, { id: nextId("T", fleet.trucks), plate }] } };
}

export const driverOfTruck = (fleet, truckId) => fleet.drivers.find((driver) => driver.assignedTruckId === truckId);

// place is the dustbin where the driver starts.
export function addDriver(fleet, { name, place, truckId = null }, now = new Date().toISOString()) {
  if (!name.trim()) return { fleet, error: "needsName" };
  if (!place) return { fleet, error: "needsPlace" };
  if (truckId && !fleet.trucks.some((truck) => truck.id === truckId)) return { fleet, error: "needsTruck" };
  if (truckId && driverOfTruck(fleet, truckId)) return { fleet, error: "truckUsed" };
  const driver = {
    id: nextId("D", fleet.drivers), name: name.trim(), assignedTruckId: truckId, isOnline: false,
    lat: place.latitude, lng: place.longitude, area: place.location, lastSeenAt: now,
  };
  return { fleet: { ...fleet, drivers: [...fleet.drivers, driver] } };
}

// One truck can have only one driver. truckId null takes the truck away.
export function assignTruck(fleet, driverId, truckId) {
  const driver = fleet.drivers.find((item) => item.id === driverId);
  if (!driver) return { fleet, error: "needsDriver" };
  if (truckId === null && driver.isOnline) return { fleet, error: "onDuty" };
  if (truckId !== null) {
    if (!fleet.trucks.some((truck) => truck.id === truckId)) return { fleet, error: "needsTruck" };
    const holder = driverOfTruck(fleet, truckId);
    if (holder && holder.id !== driverId) return { fleet, error: "truckUsed" };
  }
  return { fleet: { ...fleet, drivers: change(fleet.drivers, driverId, { assignedTruckId: truckId }) } };
}

// Checks saved data, because someone may have edited it or an older version wrote it.
export function isFleet(value) {
  const isText = (text) => typeof text === "string";
  const isList = (list) => Array.isArray(list) && list.every(isText);
  return Boolean(
    value && Array.isArray(value.trucks) && Array.isArray(value.drivers) && value.routes && typeof value.routes === "object" &&
    value.trucks.every((truck) => isText(truck?.id) && isText(truck.plate)) &&
    value.drivers.every((driver) => isText(driver?.id) && isText(driver.name) && isPoint(pointOf(driver))) &&
    Object.values(value.routes).every((route) => isList(route?.stops) && isList(route.done))
  );
}
