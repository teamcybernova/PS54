// Small helpers to read the fleet that the backend sends:
// { trucks: [{ id, plate }], drivers: [{ id, name, assignedTruckId, isOnline, lat, lng, ... }],
//   routes: { [driverId]: { stops: [binId, ...], done: [binId, ...] } } }  // stops are in visit order
// The backend decides who collects what (backend/services/dispatch.js).
export const pointOf = (driver) => ({ latitude: driver.lat, longitude: driver.lng });
export const routeOf = (fleet, driverId) => fleet.routes[driverId] ?? { stops: [], done: [] };
export const driverOfTruck = (fleet, truckId) => fleet.drivers.find((driver) => driver.assignedTruckId === truckId);

// Dustbins that need collection and are on nobody's route, fullest first.
export function waitingBins(fleet, bins) {
  const taken = new Set(Object.values(fleet.routes).flatMap((route) => route.stops));
  return bins
    .filter((bin) => bin.status === "Collection Required" && !taken.has(bin.id))
    .sort((a, b) => b.fillPercentage - a.fillPercentage || a.id.localeCompare(b.id));
}
