// Fleet dispatch: which driver collects which dustbin, and in what order.
// Only plain functions here (no database), so it can be tested on its own.
// assignmentService.js saves the result.
//
// driver = { id, isOnline, lat, lng } and these limits. A limit that is left out does not count.
//   limitL: litres the truck may hold (null: the volume is not known), usedL: litres already in it,
//   compaction: how many times smaller the waste gets in this truck,
//   accepts: the types of waste that the truck may take,
//   isSilent: not heard from, so nothing is given to them,
//   maxStops: how many stops may be on the route, minutesLeft: until the shift ends.
import { distanceKm } from "../../frontend/src/services/collectionOrder.js";
import { isPoint, orderStops } from "../../frontend/src/services/planRoute.js";

// Each stop a driver already has counts as this many extra km, so that one
// driver does not get every dustbin.
export const STOP_PENALTY_KM = 1.5;
const AREA_RADIUS_KM = 3; // further than this from every dustbin, no area name is shown
const TINY = 1e-6; // for sums of decimal numbers

const pointOf = (driver) => ({ latitude: driver.lat, longitude: driver.lng });

// Dustbins that stayed High for too long come first, then the fullest (so High before Medium).
const mostUrgentFirst = (a, b) =>
  Boolean(b.isOverdue) - Boolean(a.isOverdue) || b.fillPercentage - a.fillPercentage || a.id.localeCompare(b.id);

// For the dustbins of a driver who is away: simply the fullest first.
export const fullestFirst = (a, b) => b.fillPercentage - a.fillPercentage || a.id.localeCompare(b.id);

// The best explanation when several drivers cannot take a dustbin, each for another reason. "wasteType" is the
// last: then no truck on duty accepts this type of waste.
const REASONS = ["nextTrip", "shiftLimit", "stopLimit", "tooBig", "released", "noVolume", "silent", "wasteType"];

export const canTake = ({ accepts }, { wasteType }) => !accepts || accepts.includes(wasteType);

// Shares out the bins between the drivers who are online.
//   1. The most urgent bin is given out first.
//   2. It goes to the closest online driver who has space and time for it, where every stop
//      a driver already has adds STOP_PENALTY_KM.
//   3. Each driver's stops are put in a short order from where the driver is.
//   4. Bins in "extra" (not urgent) are added when they are within topUpKm of a new route and fit.
//   5. What is left because of full trucks is planned for later trips, after unloading at the depot.
// current: { driverId: [bin, ...] } stops the drivers keep. end: where routes finish (the depot).
// avoid: { binId: driverId } a driver who must not get this bin.
// distance, minutes: from one point to another. Straight lines if left out.
// order: which bin is given out first, if not the most urgent one.
// loadOf(bin, minutes): its litres when the truck arrives there after so many minutes.
// Returns { routes: { driverId: [binId, ...] }, later: { driverId: [[binId, ...], ...] },
//   unassigned: [binId, ...], reasons: { binId: { reason, driverId, trip } } }.
export function assignRoutesToOnlineDrivers(drivers, bins, options = {}) {
  const {
    current = {}, end, avoid = {}, distance = distanceKm, minutes = () => 0, loadOf = () => 0,
    stopMinutes = 0, unloadMinutes = 0, extra = [], topUpKm = 0, order = mostUrgentFirst,
  } = options;
  const tools = { distance, minutes, loadOf, stopMinutes, end };
  const online = drivers.filter((driver) => driver.isOnline && isPoint(pointOf(driver)));
  const plans = new Map(online.map((driver) => [driver.id, { driver, stops: [...(current[driver.id] ?? [])], changed: false }]));
  const cost = (bin) => ({ driver, stops }) => distance(pointOf(driver), bin) + stops.length * STOP_PENALTY_KM;
  const cheapestFirst = (list, bin) => {
    const costs = new Map(list.map((plan) => [plan, cost(bin)(plan)]));
    return [...list].sort((a, b) => costs.get(a) - costs.get(b));
  };

  const left = [];
  const reasons = {};
  for (const bin of [...bins].sort(order)) {
    if (!isPoint(bin)) {
      left.push(bin);
      reasons[bin.id] = { reason: "badPlace" };
      continue;
    }
    const problems = [];
    let done = false;
    for (const plan of cheapestFirst([...plans.values()], bin)) {
      const problem = avoid[bin.id] === plan.driver.id ? "released" : tryToAdd(plan, bin, tools);
      if (!problem) { done = true; break; }
      problems.push(problem);
    }
    if (done) continue;
    left.push(bin);
    reasons[bin.id] = { reason: REASONS.find((reason) => problems.includes(reason)) ?? "noDriver" };
  }

  // Not urgent, but on the way. Only for a route that is new or got new stops.
  if (topUpKm > 0) {
    const nearest = (plan, bin) => Math.min(...plan.stops.map((stop) => distance(stop, bin)));
    for (const bin of extra.filter(isPoint).sort(mostUrgentFirst)) {
      const near = [...plans.values()].filter((plan) => plan.changed && avoid[bin.id] !== plan.driver.id && nearest(plan, bin) <= topUpKm);
      cheapestFirst(near, bin).some((plan) => !tryToAdd(plan, bin, tools));
    }
  }

  const routes = {};
  for (const [id, plan] of plans) {
    if (plan.changed) {
      const ordered = orderStops(pointOf(plan.driver), plan.stops, end, distance);
      if (!problemOf(plan.driver, ordered, tools)) plan.stops = ordered;
    }
    routes[id] = plan.stops.map((bin) => bin.id);
  }

  const later = planLaterTrips(left.filter((bin) => reasons[bin.id].reason === "nextTrip"), { plans, reasons, avoid, cheapestFirst, tools, unloadMinutes });
  return { routes, later, unassigned: left.map((bin) => bin.id), reasons };
}

// Gives the bins to as few drivers as possible: all of them to one driver who has room for all, the closest
// if there are several. Otherwise the driver who can take the most gets those, and the others share the rest.
// The same options as above. Returns { routes } of the drivers who got something.
export function assignTogether(drivers, bins, options = {}) {
  const { current = {}, distance = distanceKm } = options;
  const routes = {};
  let left = bins;
  let free = drivers;
  while (left.length > 0 && free.length > 0) {
    const nearness = (driver) => Math.min(...left.map((bin) => distance(pointOf(driver), bin))) + (current[driver.id] ?? []).length * STOP_PENALTY_KM;
    const [best] = free
      .map((driver) => ({ driver, km: nearness(driver), ...assignRoutesToOnlineDrivers([driver], left, options) }))
      .sort((a, b) => a.unassigned.length - b.unassigned.length || a.km - b.km);
    if (best.unassigned.length === left.length) break; // nobody can take any of them
    routes[best.driver.id] = best.routes[best.driver.id];
    left = left.filter((bin) => best.unassigned.includes(bin.id));
    free = free.filter((driver) => driver !== best.driver);
  }
  return { routes };
}

// Why none of these drivers can take the bin, with what is missing. routes: { driverId: [bin, ...] }.
// Returns { reason: the best explanation, drivers: [{ driverId, reason, needL, freeL, missingMin }] }.
export function explainLeft(drivers, routes, bin, tools) {
  const why = drivers.map((driver) => {
    const mine = { driver, stops: routes[driver.id] ?? [] };
    const reason = tryToAdd({ ...mine }, bin, tools);
    const round = (value) => Math.round(value * 10) / 10;
    const { limitL, usedL = 0, minutesLeft } = driver;
    return {
      driverId: driver.id, reason,
      ...(["nextTrip", "tooBig"].includes(reason) && {
        needL: round(measureDriver(driver, [bin], tools).litres),
        freeL: round(Math.max(0, limitL - usedL - measureDriver(driver, mine.stops, tools).litres)),
      }),
      ...(reason === "shiftLimit" && { missingMin: Math.ceil(measureDriver(driver, routeWith(mine, bin, tools), tools).minutes - minutesLeft) }),
    };
  });
  return { reason: REASONS.find((reason) => why.some((item) => item.reason === reason)) ?? "noDriver", drivers: why };
}

// The litres and the time of one trip, from the start until the truck is at the depot.
export function measure(stops, { start, offset = 0, compaction = 1 }, { minutes = () => 0, loadOf = () => 0, stopMinutes = 0, end }) {
  let time = offset;
  let litres = 0;
  let here = start;
  for (const stop of stops) {
    time += minutes(here, stop);
    litres += loadOf(stop, time) / compaction;
    time += stopMinutes;
    here = stop;
  }
  if (end && stops.length > 0) time += minutes(here, end);
  return { litres, minutes: time };
}

const measureDriver = (driver, stops, tools) => measure(stops, { start: pointOf(driver), compaction: driver.compaction }, tools);

// Why this driver cannot have these stops, or null.
function problemOf(driver, stops, tools) {
  const { limitL = Infinity, usedL = 0, maxStops = Infinity, minutesLeft = Infinity } = driver;
  if (driver.isSilent) return "silent";
  if (limitL === null) return "noVolume";
  if (stops.length > maxStops) return "stopLimit";
  const trip = measureDriver(driver, stops, tools);
  if (trip.minutes > minutesLeft + TINY) return "shiftLimit";
  return usedL + trip.litres > limitL + TINY ? "nextTrip" : null;
}

// Puts the bin at the place in the route where it costs the shortest way.
function insert(stops, bin, start, { distance, end }) {
  let best = null;
  for (let i = 0; i <= stops.length; i++) {
    const before = i === 0 ? start : stops[i - 1];
    const next = stops[i] ?? end;
    const extra = distance(before, bin) + (next ? distance(bin, next) - distance(before, next) : 0);
    if (!best || extra < best.extra - TINY) best = { i, extra };
  }
  return stops.toSpliced(best.i, 0, bin);
}

// The route with this bin. If it is too long for the shift, the shortest order that is known is tried too.
function routeWith({ driver, stops }, bin, tools) {
  const quick = insert(stops, bin, pointOf(driver), tools);
  return problemOf(driver, quick, tools) === "shiftLimit" ? shorter(driver, quick, tools) : quick;
}
function shorter(driver, stops, tools) {
  const ordered = orderStops(pointOf(driver), stops, tools.end, tools.distance);
  return measureDriver(driver, ordered, tools).minutes < measureDriver(driver, stops, tools).minutes ? ordered : stops;
}

// Adds the bin if it fits. Otherwise returns the reason.
function tryToAdd(plan, bin, tools) {
  const { driver } = plan;
  if (!canTake(driver, bin)) return "wasteType";
  const stops = routeWith(plan, bin, tools);
  const problem = problemOf(driver, stops, tools);
  if (problem === "nextTrip" && measureDriver(driver, [bin], tools).litres > driver.limitL + TINY) return "tooBig"; // even for an empty truck
  if (problem) return problem;
  plan.stops = stops;
  plan.changed = true;
  return null;
}

// These bins are only planned, not given to the driver: a truck must be unloaded first.
function planLaterTrips(bins, { plans, reasons, avoid, cheapestFirst, tools, unloadMinutes }) {
  const later = {};
  const state = new Map([...plans.values()].map((plan) => [plan, { trips: [], count: plan.stops.length, time: measureDriver(plan.driver, plan.stops, tools).minutes }]));
  for (const bin of bins) {
    const problems = [];
    for (const plan of cheapestFirst([...plans.values()].filter(({ driver }) => avoid[bin.id] !== driver.id && driver.limitL !== null && !driver.isSilent && canTake(driver, bin)), bin)) {
      const { driver } = plan;
      const mine = state.get(plan);
      const { limitL = Infinity, maxStops = Infinity, minutesLeft = Infinity, compaction } = driver;
      if (mine.count + 1 > maxStops) { problems.push("stopLimit"); continue; }
      const start = tools.end ?? pointOf(driver);
      const tryTrip = (stops, offset) => {
        const next = insert(stops, bin, start, tools);
        return { stops: next, offset, ...measure(next, { start, offset, compaction }, tools) };
      };
      const last = mine.trips.at(-1);
      let trip = last && tryTrip(last.stops, last.offset);
      const isNew = !trip || trip.litres > limitL + TINY;
      if (isNew) trip = tryTrip([], (last?.minutes ?? mine.time) + unloadMinutes);
      if (trip.litres > limitL + TINY) { problems.push("tooBig"); continue; }
      if (trip.minutes > minutesLeft + TINY) { problems.push("shiftLimit"); continue; }
      if (isNew) mine.trips.push(trip);
      else mine.trips[mine.trips.length - 1] = trip;
      mine.count++;
      reasons[bin.id] = { reason: "nextTrip", driverId: driver.id, trip: mine.trips.length + 1 };
      later[driver.id] = mine.trips.map(({ stops }) => stops.map((stop) => stop.id));
      break;
    }
    if (!reasons[bin.id].driverId) reasons[bin.id] = { reason: REASONS.find((reason) => problems.includes(reason)) ?? "nextTrip" };
  }
  return later;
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
