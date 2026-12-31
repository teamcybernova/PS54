// Links that open the driver's route in Google Maps. They need no API key.
// Google allows at most 3 stops on the way on a phone, so a long route is split into legs.
export const LEG_SIZE = 4; // 3 stops on the way and the destination
export const DEPOT_ID = "depot";

// Every place in the order of the app: the stops, the depot, then the stops of each later trip and the
// depot again. hasLoad: something is in the truck, so it must go to the depot even without a stop.
export function placesOf({ stops, laterTrips, depot, hasLoad }) {
  const toDepot = { ...depot, id: DEPOT_ID };
  const first = stops.length > 0 || hasLoad ? [...stops, toDepot] : [];
  return [...first, ...laterTrips.flatMap((trip) => [...trip, toDepot])];
}

// Without an origin, Google Maps starts from where the phone is.
export function mapsLink(leg) {
  const short = (value) => Number(value.toFixed(6)); // about 10 cm
  const points = leg.map(({ latitude, longitude }) => `${short(latitude)},${short(longitude)}`);
  const query = new URLSearchParams({ api: "1", destination: points.at(-1) });
  if (points.length > 1) query.set("waypoints", points.slice(0, -1).join("|"));
  query.set("travelmode", "driving");
  return `https://www.google.com/maps/dir/?${query}`;
}

// ---- The plan ----
// The plan remembers the route as the driver last saw it, so finished stops do not renumber the legs.
// gone: 0 = still to do, 1 = can come back (it is being checked), 2 = finished.

export const newPlan = (places) => places.map(({ id }) => ({ id, gone: 0 }));

// Compares the plan with the places that are left now. away: stops that are being checked, reported or
// not yet sent. done: finished stops. Returns the plan with what is finished, or a new plan and
// isChanged: true if stops were added, taken away or put in another order.
export function followPlan(plan, places, { away, done }) {
  if (!plan || plan.every((item) => item.gone)) {
    return places.length > 0 || !plan ? { plan: newPlan(places), isChanged: false } : { plan, isChanged: false };
  }
  const next = [];
  let i = 0; // the first place in "places" that was not found yet
  for (const item of plan) {
    if (item.gone !== 2 && item.id === places[i]?.id) {
      next.push({ id: item.id, gone: 0 });
      i++;
      continue;
    }
    // The first depot on the way is behind the driver after the unloading.
    const isPassed = done.has(item.id) || (item.id === DEPOT_ID && i === 0);
    if (!item.gone && !isPassed && !away.has(item.id)) return { plan: newPlan(places), isChanged: true };
    next.push({ id: item.id, gone: away.has(item.id) && !isPassed ? 1 : 2 });
  }
  return i === places.length ? { plan: next, isChanged: false } : { plan: newPlan(places), isChanged: true };
}

// The places that are left in each leg. A finished leg is an empty list.
export function legsOf(plan, places) {
  const legs = [];
  let i = 0;
  plan.forEach((item, index) => {
    if (index % LEG_SIZE === 0) legs.push([]);
    if (!item.gone) legs.at(-1).push(places[i++]);
  });
  return legs;
}
