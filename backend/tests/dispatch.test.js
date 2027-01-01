// The plain dispatch rules, without a database.
import test from "node:test";
import assert from "node:assert/strict";
import { distanceKm } from "../../frontend/src/services/collectionOrder.js";
import { sampleBins } from "../database/sampleBins.js";
import { assignRoutesToOnlineDrivers, assignTogether, explainLeft, nearestArea } from "../services/dispatch.js";

const driver = (id, lat, lng, isOnline = true) => ({ id, isOnline, lat, lng });
const bin = (id, latitude, longitude, fillPercentage = 80) => ({ id, latitude, longitude, fillPercentage, status: "Collection Required" });

test("haversine: one degree along the equator is 111.2 km", () => {
  assert.equal(distanceKm({ latitude: 0, longitude: 0 }, { latitude: 0, longitude: 1 }).toFixed(1), "111.2");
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

test("stops a driver already has stay with that driver", () => {
  const drivers = [driver("A", 0, 0), driver("B", 0, 1)];
  // KEPT is closest to B, but A already has it.
  const { routes } = assignRoutesToOnlineDrivers(drivers, [bin("NEW", 0, 0.9)], { current: { A: [bin("KEPT", 0, 1)] } });
  assert.deepEqual(routes, { A: ["KEPT"], B: ["NEW"] });
});

test("0 drivers online: everything waits, fullest first", () => {
  const { routes, unassigned } = assignRoutesToOnlineDrivers([driver("A", 0, 0, false)], [bin("X", 0, 0, 80), bin("Y", 0, 0, 95)]);
  assert.deepEqual(routes, {});
  assert.deepEqual(unassigned, ["Y", "X"]);
});

test("the area name is the closest dustbin, or nothing when it is far away", () => {
  const bins = sampleBins.map(([id, location, latitude, longitude]) => ({ id, location, latitude, longitude }));
  assert.equal(nearestArea({ latitude: 19.0186, longitude: 72.8446 }, bins), "Dadar Station");
  assert.equal(nearestArea({ latitude: 28.6, longitude: 77.2 }, bins), null);
});

// ---- All dustbins of a driver who is away ----

const litres = { loadOf: (item) => item.fillPercentage }; // 100 litres each

test("together: the closest driver with room for all gets all", () => {
  const bins = [bin("X", 0, 0.1), bin("Y", 0, 0.2), bin("Z", 0, 0.3)];
  const drivers = [{ ...driver("NEAR", 0, 0.1), limitL: 200 }, driver("FAR", 0, 0.9), driver("MID", 0, 0.5)];
  assert.deepEqual(assignTogether(drivers, bins, litres).routes, { MID: ["Z", "Y", "X"] });
});

test("together: if nobody can take all, the one who can take the most comes first, and nothing is lost", () => {
  const bins = [1, 2, 3, 4, 5].map((n) => bin("X" + n, 0, n / 100, 90 - n));
  const { routes } = assignTogether([{ ...driver("A", 0, 0), limitL: 180 }, { ...driver("B", 0, 1), limitL: 270 }], bins, litres);
  assert.deepEqual([routes.B.toSorted(), routes.A.toSorted()], [["X1", "X2", "X3"], ["X4", "X5"]]);
});

const timed = { distance: distanceKm, minutes: distanceKm, loadOf: () => 0, end: { latitude: 0, longitude: 0 } };
const places = [[0.25, 0.25], [0.35, 0.45], [0.15, 0.05], [0.05, 0.05], [0.5, 0.2], [0.1, 0.5]].map(([lat, lng], n) => bin("X" + n, lat, lng, 90 - n));

test("a dustbin is not refused for its time while a shorter order of the stops would fit", () => {
  assert.deepEqual(assignRoutesToOnlineDrivers([{ ...driver("A", 0, 0), minutesLeft: 190 }], places, timed).unassigned, []);
});

test("the missing minutes are exact: with that much more time it fits", () => {
  for (let minutesLeft = 100; minutesLeft < 190; minutesLeft += 5) {
    const one = { ...driver("A", 0, 0), minutesLeft };
    const { routes, unassigned } = assignRoutesToOnlineDrivers([one], places, timed);
    const route = { A: routes.A.map((id) => places.find((item) => item.id === id)) };
    for (const id of unassigned) {
      const item = places.find((other) => other.id === id);
      const { reason, drivers: [{ missingMin }] } = explainLeft([one], route, item, timed);
      assert.ok(reason === "shiftLimit" && missingMin > 0);
      assert.equal(explainLeft([{ ...one, minutesLeft: minutesLeft + missingMin }], route, item, timed).drivers[0].reason, null, `${id} at ${minutesLeft}`);
    }
  }
});
