// Member 3: which bins to visit, and in what order.
// No map code here, so it can be tested on its own.
import { distanceKm } from "./collectionOrder.js";

const isPoint = (p) =>
  Number.isFinite(p?.latitude) && Number.isFinite(p?.longitude) &&
  Math.abs(p.latitude) <= 90 && Math.abs(p.longitude) <= 180;

// Length of the round trip: depot -> every stop -> depot.
function loopLength(depot, stops) {
  if (stops.length === 0) return 0;
  const path = [depot, ...stops, depot];
  return path.slice(1).reduce((sum, point, i) => sum + distanceKm(path[i], point), 0);
}

// Step 1: always drive to the closest bin not yet visited.
function nearestNeighbour(depot, bins) {
  const left = [...bins];
  const order = [];
  let here = depot;
  while (left.length > 0) {
    let best = 0;
    for (let i = 1; i < left.length; i++) {
      if (distanceKm(here, left[i]) < distanceKm(here, left[best])) best = i;
    }
    here = left.splice(best, 1)[0];
    order.push(here);
  }
  return order;
}

// Step 2 (2-opt): reverse parts of the route while that makes it shorter.
function twoOpt(depot, order) {
  let best = order;
  let bestLength = loopLength(depot, best);
  let improved = true;
  while (improved) {
    improved = false;
    for (let i = 0; i < best.length - 1; i++) {
      for (let j = i + 1; j < best.length; j++) {
        const next = [...best.slice(0, i), ...best.slice(i, j + 1).reverse(), ...best.slice(j + 1)];
        const length = loopLength(depot, next);
        if (length < bestLength - 1e-9) {
          [best, bestLength, improved] = [next, length, true];
        }
      }
    }
  }
  return best;
}

// Bins marked "Collection Required" are always visited.
// Medium priority bins are added only when includeMedium is true.
export function planRoute(depot, bins, includeMedium = false) {
  const wanted = bins.filter(
    (bin) => bin.status === "Collection Required" || (includeMedium && bin.priority === "Medium")
  );
  const usable = isPoint(depot) ? wanted.filter(isPoint) : [];
  const order = twoOpt(depot, nearestNeighbour(depot, usable));
  return {
    order, // bins in visit order
    skipped: wanted.filter((bin) => !usable.includes(bin)),
    distanceKm: Math.round(loopLength(depot, order) * 10) / 10,
  };
}
