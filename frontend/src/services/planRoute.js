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

// Both steps work with place numbers: 0 is the start, the last number is the end.
// km[a][b] is the distance from a to b. By road it can differ from the way back.

// Step 1: always drive to the closest bin not yet visited.
function nearestNeighbour(km, count) {
  const left = Array.from({ length: count }, (_, i) => i + 1);
  const order = [];
  let here = 0;
  while (left.length > 0) {
    let best = 0;
    for (let i = 1; i < left.length; i++) {
      if (km[here][left[i]] < km[here][left[best]]) best = i;
    }
    here = left.splice(best, 1)[0];
    order.push(here);
  }
  return order;
}

// Step 2 (2-opt): reverse parts of the route while that makes it shorter.
function twoOpt(km, order) {
  const path = [0, ...order, order.length + 1];
  // there[i] and back[i]: length from the start to place i of the path, driven forwards and backwards.
  // With them, the change of a reversed part is known without measuring the whole route again.
  let there, back;
  const measure = () => {
    there = [0];
    back = [0];
    for (let i = 1; i < path.length; i++) {
      there.push(there[i - 1] + km[path[i - 1]][path[i]]);
      back.push(back[i - 1] + km[path[i]][path[i - 1]]);
    }
  };
  measure();
  let improved = true;
  while (improved) {
    improved = false;
    for (let i = 1; i < path.length - 2; i++) {
      for (let j = i + 1; j < path.length - 1; j++) {
        const now = there[j + 1] - there[i - 1];
        const reversed = km[path[i - 1]][path[j]] + back[j] - back[i] + km[path[i]][path[j + 1]];
        if (reversed < now - 1e-9) {
          path.splice(i, j - i + 1, ...path.slice(i, j + 1).reverse());
          measure();
          improved = true;
        }
      }
    }
  }
  return path.slice(1, -1);
}

// Both steps together. The fleet page uses this for each driver.
export function orderStops(start, stops, end = start, distance = distanceKm) {
  const places = [start, ...stops, end];
  const km = places.map((from) => places.map((to) => (from === to ? 0 : distance(from, to))));
  return twoOpt(km, nearestNeighbour(km, stops.length)).map((number) => places[number]);
}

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
