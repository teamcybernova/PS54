import test from "node:test";
import assert from "node:assert/strict";
import { sampleBins } from "../../../backend/database/sampleBins.js";
import {
  SEED_DUSTBINS, createSampleFleet, haversineKm, assignRoutesToOnlineDrivers, syncRoutes, setDuty,
  unassignedBins, routeOf, addTruck, addDriver, assignTruck, isFleet, nearestArea,
} from "./dispatch.js";

const depot = { latitude: 18.984, longitude: 72.843 };
const live = (changes = {}) => sampleBins.map(([id, location, latitude, longitude, fill]) => {
  const fillPercentage = changes[id]?.fillPercentage ?? fill;
  return { id, location, latitude, longitude, fillPercentage, status: fillPercentage >= 76 ? "Collection Required" : "Pending", ...changes[id] };
});
const collected = { fillPercentage: 0, status: "Collected" };
const start = (bins = live()) => syncRoutes(createSampleFleet(), bins, { depot });
const allStops = (fleet) => Object.values(fleet.routes).flatMap((route) => route.stops).sort();
const NEEDED = ["B003", "B004", "B005", "B011", "B014"]; // 76% or more in the sample data
const driver = (id, lat, lng, isOnline = true) => ({ id, isOnline, lat, lng });
const bin = (id, latitude, longitude, fillPercentage = 80) => ({ id, latitude, longitude, fillPercentage, status: "Collection Required" });

test("the seeded dustbins match the backend", () => {
  assert.deepEqual(SEED_DUSTBINS, sampleBins.map(([id, location, latitude, longitude]) => ({ id, location, latitude, longitude })));
});

test("haversine: one degree along the equator is 111.2 km", () => {
  assert.equal(haversineKm({ latitude: 0, longitude: 0 }, { latitude: 0, longitude: 1 }).toFixed(1), "111.2");
});

test("only online drivers get stops, and each goes to the nearest", () => {
  const drivers = [driver("A", 0, 0), driver("B", 0, 1), driver("C", 0, 0.5, false)];
  const { routes, unassigned } = assignRoutesToOnlineDrivers(drivers, [bin("X", 0, 0.1), bin("Y", 0, 0.9)]);
  assert.deepEqual(routes, { A: ["X"], B: ["Y"] });
  assert.deepEqual(unassigned, []);
});

test("the fuller bin is given out first", () => {
  // Both bins are closest to A. The fullest gets A; the penalty then sends the other to B.
  const drivers = [driver("A", 0, 0), driver("B", 0, 0.01)];
  const { routes } = assignRoutesToOnlineDrivers(drivers, [bin("LESS", 0, 0, 80), bin("FULL", 0, 0, 99)]);
  assert.deepEqual(routes, { A: ["FULL"], B: ["LESS"] });
});

test("the penalty shares stops between drivers in the same place", () => {
  const drivers = [driver("A", 0, 0), driver("B", 0, 0)];
  const { routes } = assignRoutesToOnlineDrivers(drivers, [1, 2, 3, 4].map((n) => bin("X" + n, 0, n / 1000)));
  assert.deepEqual([routes.A.length, routes.B.length], [2, 2]);
});

test("stops are put in a sensible order", () => {
  const bins = [bin("FAR", 0, 0.03, 99), bin("NEAR", 0, 0.01, 80), bin("MID", 0, 0.02, 90)];
  assert.deepEqual(assignRoutesToOnlineDrivers([driver("A", 0, 0)], bins, { end: { latitude: 0, longitude: 0.04 } }).routes.A, ["NEAR", "MID", "FAR"]);
});

test("sample fleet: every full bin is on exactly one route", () => {
  assert.deepEqual(allStops(start()), NEEDED);
});

test("0 drivers online: everything waits, fullest first", () => {
  let fleet = start();
  for (const id of ["D1", "D2"]) fleet = setDuty(fleet, id, false, live(), { depot }).fleet;
  assert.deepEqual(allStops(fleet), []);
  assert.deepEqual(unassignedBins(fleet, live()).map((b) => b.id), ["B005", "B003", "B014", "B011", "B004"]);
  assert.equal(syncRoutes(fleet, live(), { depot }), fleet); // and it does not loop
  fleet = setDuty(fleet, "D3", true, live(), { depot }).fleet;
  assert.deepEqual(routeOf(fleet, "D3").stops.toSorted(), NEEDED);
});

test("going offline mid-route: finished stops stay, unfinished ones move", () => {
  let fleet = start();
  const first = routeOf(fleet, "D2").stops[0];
  const bins = live({ [first]: collected });
  fleet = syncRoutes(fleet, bins, { depot });
  assert.deepEqual(routeOf(fleet, "D2").done, [first]);
  const d1Before = routeOf(fleet, "D1").stops;

  fleet = setDuty(fleet, "D2", false, bins, { depot }).fleet;
  assert.deepEqual(routeOf(fleet, "D2"), { stops: [], done: [first] });
  assert.ok(d1Before.every((id) => routeOf(fleet, "D1").stops.includes(id)));
  assert.deepEqual(allStops(fleet), NEEDED.filter((id) => id !== first));

  fleet = setDuty(fleet, "D2", true, bins, { depot }).fleet; // back again: gets a share, keeps progress
  assert.ok(routeOf(fleet, "D2").stops.length > 0);
  assert.deepEqual(routeOf(fleet, "D2").done, [first]);
});

test("a stop emptied elsewhere counts, a cancelled or deleted one does not", () => {
  let fleet = start();
  const owner = (id) => Object.keys(fleet.routes).find((d) => routeOf(fleet, d).stops.includes(id));
  const [a, b, c] = ["B005", "B003", "B014"].map((id) => [id, owner(id)]);
  const bins = live({ B005: collected, B003: { status: "Pending" } }).filter((x) => x.id !== "B014");
  fleet = syncRoutes(fleet, bins, { depot });
  assert.ok(routeOf(fleet, a[1]).done.includes("B005"));
  assert.ok(!routeOf(fleet, b[1]).done.includes("B003"));
  assert.ok(!routeOf(fleet, c[1]).done.includes("B014"));
  assert.deepEqual(allStops(fleet), ["B004", "B011"]);
});

test("a new full bin is added without moving the other stops; no change gives the same object", () => {
  const fleet = start();
  assert.equal(syncRoutes(fleet, live(), { depot }), fleet);
  const next = syncRoutes(fleet, live({ B008: { fillPercentage: 90 } }), { depot });
  for (const id of ["D1", "D2"]) assert.ok(routeOf(fleet, id).stops.every((stop) => routeOf(next, id).stops.includes(stop)));
  assert.ok(allStops(next).includes("B008"));
});

test("a truck can have only one driver", () => {
  const fleet = createSampleFleet();
  assert.equal(assignTruck(fleet, "D4", "T1").error, "truckUsed");
  assert.equal(assignTruck(fleet, "D4", "T1").fleet, fleet);
  assert.equal(addDriver(fleet, { name: "X", place: SEED_DUSTBINS[0], truckId: "T1" }).error, "truckUsed");
  assert.equal(assignTruck(fleet, "D4", "T4").fleet.drivers[3].assignedTruckId, "T4");
  assert.equal(assignTruck(fleet, "D1", null).error, "onDuty");
  assert.equal(setDuty(fleet, "D4", true, live(), { depot }).error, "needsTruck");
});

test("new trucks and drivers are checked", () => {
  const fleet = createSampleFleet();
  assert.equal(addTruck(fleet, " ").error, "needsPlate");
  assert.equal(addTruck(fleet, "mh 01 demo 1").error, "plateUsed");
  assert.deepEqual(addTruck(fleet, "mh-02-ab-9").fleet.trucks.at(-1), { id: "T5", plate: "MH-02-AB-9" });
  assert.equal(addDriver(fleet, { name: "", place: SEED_DUSTBINS[0] }).error, "needsName");
  assert.equal(addDriver(fleet, { name: "Sam", place: SEED_DUSTBINS[0] }).fleet.drivers.at(-1).id, "D5");
});

test("only one driver follows this device's GPS", () => {
  const point = { latitude: 18.99, longitude: 72.82 };
  let { fleet } = setDuty(createSampleFleet(), "D3", true, live(), { depot, point });
  assert.equal(fleet.gpsDriverId, "D3");
  assert.equal(fleet.drivers[2].lat, 18.99);
  fleet = setDuty(fleet, "D1", false, live(), { depot }).fleet;
  fleet = setDuty(fleet, "D1", true, live(), { depot, point }).fleet;
  assert.equal(fleet.gpsDriverId, "D3");
  assert.notEqual(fleet.drivers[0].lat, 18.99);
  assert.equal(nearestArea({ latitude: 28.6, longitude: 77.2 }, live()), null);
});

test("damaged saved data is recognised", () => {
  assert.ok(isFleet(JSON.parse(JSON.stringify(start()))));
  for (const bad of [null, 5, {}, { trucks: [], drivers: [{ id: "D1" }], routes: {} }, { trucks: [], drivers: [], routes: { D1: {} } }]) assert.ok(!isFleet(bad));
});
