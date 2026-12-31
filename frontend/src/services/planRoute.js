// Member 3: which bins to visit, and in what order.
// No map code here, so it can be tested on its own.
import { distanceKm } from "./collectionOrder.js";

export const isPoint = (p) =>
  Number.isFinite(p?.latitude) && Number.isFinite(p?.longitude) &&
  Math.abs(p.latitude) <= 90 && Math.abs(p.longitude) <= 180;

// Length of the trip: start -> every stop -> end. Without an end it is a round trip.
// distance can be another function than a straight line, for example by road.
export function routeLength(start, stops, end = start, distance = distanceKm) {
  if (stops.length === 0) return 0;
  const path = [start, ...stops, end];
  return path.slice(1).reduce((sum, point, i) => sum + distance(path[i], point), 0);
}

// Step 1: always drive to the closest bin not yet visited.
function nearestNeighbour(depot, bins, distance) {
  const left = [...bins];
  const order = [];
  let here = depot;
  while (left.length > 0) {
    let best = 0;
    for (let i = 1; i < left.length; i++) {
      if (distance(here, left[i]) < distance(here, left[best])) best = i;
    }
    here = left.splice(best, 1)[0];
    order.push(here);
  }
  return order;
}

// Step 2 (2-opt): reverse parts of the route while that makes it shorter.
function twoOpt(start, order, end, distance) {
  let best = order;
  let bestLength = routeLength(start, best, end, distance);
  let improved = true;
  while (improved) {
    improved = false;
    for (let i = 0; i < best.length - 1; i++) {
      for (let j = i + 1; j < best.length; j++) {
        const next = [...best.slice(0, i), ...best.slice(i, j + 1).reverse(), ...best.slice(j + 1)];
        const length = routeLength(start, next, end, distance);
        if (length < bestLength - 1e-9) {
          [best, bestLength, improved] = [next, length, true];
        }
      }
    }
  }
  return best;
}

// Both steps together. The fleet page uses this for each driver.
export const orderStops = (start, stops, end = start, distance = distanceKm) =>
  twoOpt(start, nearestNeighbour(start, stops, distance), end, distance);

// Bins marked "Collection Required" are always visited.
// Medium priority bins are added only when includeMedium is true.
export function planRoute(depot, bins, includeMedium = false) {
  const wanted = bins.filter(
    (bin) => bin.status === "Collection Required" || (includeMedium && bin.priority === "Medium")
  );
  const usable = isPoint(depot) ? wanted.filter(isPoint) : [];
  const order = orderStops(depot, usable);
  return {
    order, // bins in visit order
    skipped: wanted.filter((bin) => !usable.includes(bin)),
    distanceKm: Math.round(routeLength(depot, order) * 10) / 10,
  };
}
