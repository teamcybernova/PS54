import test from "node:test";
import assert from "node:assert/strict";
import { orderStops, planRoute } from "./planRoute.js";

const depot = { latitude: 0, longitude: 0 };
const bin = (id, latitude, longitude, extra) =>
  ({ id, latitude, longitude, status: "Collection Required", priority: "High", ...extra });
const ids = (route) => route.order.map((b) => b.id);

test("no bins gives an empty route", () => {
  const route = planRoute(depot, []);
  assert.deepEqual(ids(route), []);
  assert.equal(route.distanceKm, 0);
});

test("one bin is a round trip", () => {
  assert.equal(planRoute(depot, [bin("A", 0, 1)]).distanceKm, 222.4);
});

test("bins on a line are visited without going back and forth", () => {
  const route = planRoute(depot, [bin("C", 0, 3), bin("A", 0, 1), bin("B", 0, 2)]);
  assert.equal(route.distanceKm, 667.2);
});

test("Medium bins are only added when asked", () => {
  const bins = [bin("A", 0, 1), bin("M", 0, 2, { status: "Pending", priority: "Medium" })];
  assert.deepEqual(ids(planRoute(depot, bins)), ["A"]);
  assert.equal(planRoute(depot, bins, true).order.length, 2);
});

test("Low and collected bins are left out", () => {
  const bins = [bin("L", 0, 1, { status: "Collected", priority: "Low" })];
  assert.deepEqual(ids(planRoute(depot, bins, true)), []);
});

test("bad coordinates are skipped", () => {
  const route = planRoute(depot, [bin("A", 0, 1), bin("X", null, 1), bin("Y", 200, 1)]);
  assert.deepEqual(ids(route), ["A"]);
  assert.equal(route.skipped.length, 2);
});

test("a long route measures each pair of places only once", () => {
  const stops = Array.from({ length: 60 }, (_, i) => ({ latitude: 18.9 + ((i * 37) % 60) / 500, longitude: 72.8 + ((i * 23) % 60) / 700 }));
  let calls = 0;
  const distance = (a, b) => { calls++; return Math.hypot(a.latitude - b.latitude, a.longitude - b.longitude); };
  const order = orderStops({ latitude: 18.95, longitude: 72.82 }, stops, undefined, distance);
  assert.equal(new Set(order).size, 60);
  assert.ok(calls <= 62 * 62, `${calls} calls`);
});
