// Small helpers to read the fleet that the backend sends:
// { trucks: [{ id, plate }], drivers: [{ id, name, assignedTruckId, isOnline, lat, lng, ... }],
//   routes: { [driverId]: { stops: [binId, ...], done: [binId, ...] } } }  // stops are in visit order
// The backend decides who collects what (backend/services/dispatch.js).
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

// Dustbins that need collection and are on nobody's route, fullest first.
export function waitingBins(fleet, bins) {
  const taken = new Set(Object.values(fleet.routes).flatMap((route) => route.stops));
  return bins
    .filter((bin) => bin.status === "Collection Required" && !taken.has(bin.id))
    .sort((a, b) => b.fillPercentage - a.fillPercentage || a.id.localeCompare(b.id));
}
