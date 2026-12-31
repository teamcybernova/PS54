import test from "node:test";
import assert from "node:assert/strict";
import { DEPOT_ID, followPlan, legsOf, mapsLink, newPlan, placesOf } from "./mapsRoute.js";

const depot = { latitude: 18.984, longitude: 72.843 };
const bin = (n) => ({ id: `B${n}`, latitude: (18900 + n) / 1000, longitude: (72800 + n) / 1000 });
const bins = (...numbers) => numbers.map(bin);
const range = (count) => Array.from({ length: count }, (_, i) => bin(i + 1));
const ids = (list) => list.map((place) => place.id);
const D = DEPOT_ID;

// What Google Maps reads from the link.
function read(link) {
  const url = new URL(link);
  const { waypoints, ...rest } = Object.fromEntries(url.searchParams);
  return { address: url.origin + url.pathname, waypoints: waypoints?.split("|") ?? [], ...rest };
}
const legs = (places) => legsOf(newPlan(places), places);

for (const [count, sizes] of [[1, [1]], [4, [4]], [5, [4, 1]], [12, [4, 4, 4]]]) {
  test(`${count} places: ${sizes.length} leg(s)`, () => {
    const places = range(count);
    const made = legs(places);
    assert.deepEqual(made.map((leg) => leg.length), sizes);
    assert.deepEqual(ids(made.flat()), ids(places)); // the order of the app, nothing lost, nothing twice
    const seen = made.flatMap((leg) => { const { waypoints, destination } = read(mapsLink(leg)); return [...waypoints, destination]; });
    assert.deepEqual(seen, places.map((p) => `${p.latitude},${p.longitude}`));
    for (const leg of made) {
      const link = read(mapsLink(leg));
      assert.equal(link.address, "https://www.google.com/maps/dir/");
      assert.deepEqual([link.api, link.travelmode], ["1", "driving"]);
      assert.ok(link.waypoints.length <= 3);
      assert.ok(!("origin" in link) && !("key" in link));
    }
  });
}

test("one place has no waypoints, and the signs in a link are encoded", () => {
  assert.equal(mapsLink(bins(1)), "https://www.google.com/maps/dir/?api=1&destination=18.901%2C72.801&travelmode=driving");
  assert.match(mapsLink(bins(1, 2, 3)), /waypoints=18\.901%2C72\.801%7C18\.902%2C72\.802&/);
});

test("the depot comes after every trip, and last of all", () => {
  const places = (more) => ids(placesOf({ stops: [], laterTrips: [], depot, ...more }));
  assert.deepEqual(places({ stops: bins(1, 2), laterTrips: [bins(3), bins(4, 5)] }), ["B1", "B2", D, "B3", D, "B4", "B5", D]);
  assert.deepEqual(places({ stops: bins(1) }), ["B1", D]);
  assert.deepEqual(places({ laterTrips: [bins(3)], hasLoad: true }), [D, "B3", D]); // the truck is full: unload first
  assert.deepEqual(places({ hasLoad: true }), [D]); // only the way back is left
  assert.deepEqual(places({}), []);
});

// ---- What happens while the driver works ----

const plan = (places) => newPlan(places);
const follow = (old, places, away = [], done = []) => followPlan(old, places, { away: new Set(away), done: new Set(done) });
const depotPlace = placesOf({ stops: [], laterTrips: [], depot, hasLoad: true })[0];

test("collecting is progress: the legs keep their numbers and lose what is done", () => {
  const places = [...range(5), depotPlace];
  let { plan: now, isChanged } = follow(plan(places), places.slice(2), ["B1"], ["B2"]);
  assert.equal(isChanged, false);
  assert.deepEqual(legsOf(now, places.slice(2)).map(ids), [["B3", "B4"], ["B5", D]]);
  ({ plan: now, isChanged } = follow(now, places.slice(4), [], [])); // done lists start again at 0 after a trip
  assert.equal(isChanged, true); // B3 and B4 were taken away
  assert.deepEqual(legsOf(now, places.slice(4)).map(ids), [["B5", D]]);
});

test("the list of finished stops may start again at 0", () => {
  const places = [...bins(1), depotPlace, ...bins(2), depotPlace];
  const first = follow(plan(places), places.slice(1), [], ["B1"]);
  const second = follow(first.plan, places.slice(2), [], []); // unloaded: the depot is behind the driver
  assert.deepEqual([first.isChanged, second.isChanged], [false, false]);
  assert.deepEqual(legsOf(second.plan, places.slice(2)).map(ids), [["B2", D]]);
});

test("a rejected stop comes back to its place", () => {
  const places = [...range(5), depotPlace];
  const { plan: now } = follow(plan(places), places.slice(1), ["B1"]);
  const back = follow(now, places);
  assert.equal(back.isChanged, false);
  assert.deepEqual(ids(legsOf(back.plan, places)[0]), ["B1", "B2", "B3", "B4"]);
});

test("a new, removed or moved stop changes the route", () => {
  const places = [...range(3), depotPlace];
  const same = follow(plan(places), places);
  assert.equal(same.isChanged, false);
  for (const changed of [[...range(4), depotPlace], [...bins(1, 3), depotPlace], [...bins(2, 1, 3), depotPlace], []]) {
    const answer = follow(plan(places), changed);
    assert.equal(answer.isChanged, true, ids(changed).join());
    assert.deepEqual(ids(legsOf(answer.plan, changed).flat()), ids(changed));
  }
  // Collected before, and full again: that is a new stop.
  const done = follow(plan(places), places.slice(1), [], ["B1"]).plan;
  assert.equal(follow(done, places).isChanged, true);
});

test("the first route, or a new one after everything was finished, is not a change", () => {
  assert.equal(follow(null, range(2)).isChanged, false);
  assert.equal(follow(plan([]), range(2)).isChanged, false);
  const finished = follow(plan(range(1)), [], [], ["B1"]).plan;
  assert.equal(follow(finished, bins(7, 8)).isChanged, false);
});
