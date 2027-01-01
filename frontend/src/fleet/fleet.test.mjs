// Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { lastSeen, onLiveMap, receiversFor, stopsToAssign, sumOf } from "./fleet.js";

const driver = (id, isOnline) => ({ id, isOnline, lat: 19, lng: 72.8 });
const bin = (id) => ({ id, latitude: 19, longitude: 72.8 });

test("the live map shows drivers on duty, and others only while they have stops", () => {
  const fleet = {
    drivers: [driver("D1", true), driver("D2", false), driver("D3", false), driver("D4", true)],
    routes: { D1: { stops: ["B2", "B1"], done: [] }, D3: { stops: ["B3", "B9"], done: [] } },
  };
  const shown = onLiveMap(fleet, [bin("B1"), bin("B2"), bin("B3")]);
  assert.deepEqual(shown.map((item) => [item.letter, item.driver.id, item.stops.map((stop) => stop.id)]), [["A", "D1", ["B2", "B1"]], ["B", "D3", ["B3"]], ["C", "D4", []]]);
});

test("more than 26 drivers still have different letters", () => {
  const drivers = Array.from({ length: 60 }, (_, index) => driver(`D${index + 1}`, true));
  const letters = onLiveMap({ drivers, routes: {} }, []).map((item) => item.letter);
  assert.deepEqual([letters[25], letters[26], new Set(letters).size], ["Z", "AA", 60]);
});

test("last seen is the newest sign of the driver", () => {
  assert.equal(lastSeen({ heartbeatAt: null, lastSeenAt: "2026-01-01T10:00:00.000Z" }), "2026-01-01T10:00:00.000Z");
  assert.equal(lastSeen({ heartbeatAt: "2026-01-01T11:00:00.000Z", lastSeenAt: "2026-01-01T10:00:00.000Z" }), "2026-01-01T11:00:00.000Z");
});

const stop = (id, fillPercentage, status = "Collection Required", latitude = 19) => ({ ...bin(id), fillPercentage, status, latitude });

test("the bins to assign: pending ones fullest first, then the ones that are being checked", () => {
  const fleet = { drivers: [], routes: { D1: { stops: ["B1", "B2", "B3", "B4"], done: [] } } };
  const bins = [stop("B1", 80), stop("B2", 99, "Verifying"), stop("B3", 95), stop("B4", 80), stop("B5", 100)];
  assert.deepEqual(stopsToAssign(fleet, bins, "D1").map((item) => item.id), ["B3", "B1", "B4", "B2"]);
});

test("who can get them: others on duty, closest first, with their free space; without a connection last", () => {
  const on = (id, lat, more) => ({ ...driver(id, true), lat, load: { limitL: 900, collectedL: 200, assignedL: 100.4 }, ...more });
  const drivers = [on("D1", 19), on("D2", 19.2), on("D3", 19.1), on("D4", 19, { isSilent: true }), { ...on("D5", 19), isOnline: false }];
  drivers[1].load = { limitL: 900, collectedL: 850, assignedL: 100 };
  const found = receiversFor({ drivers }, [stop("B1", 80, undefined, 19), stop("B2", 80, undefined, 19.19), stop("B3", 80, "Verifying", 19.1)], "D1");
  assert.deepEqual(found.map((item) => [item.driver.id, item.km.toFixed(1), item.freeL]), [["D2", "1.1", 0], ["D3", "10.0", 600], ["D4", "0.0", 600]]);
});

test("the sum of a load: the whole litres add up, and the share is of the usable capacity", () => {
  assert.deepEqual(sumOf({ limitL: 1800, collectedL: 300.4, assignedL: 228.4, newL: 811.4 }), { a: 300, b: 229, c: 811, total: 1340, percent: 74, limitL: 1800 });
  assert.deepEqual(sumOf({ limitL: 450, collectedL: 0, assignedL: 444 }), { a: 0, b: 444, c: 0, total: 444, percent: 99, limitL: 450 });
  for (let n = 0; n < 200; n++) {
    const { a, b, c, total } = sumOf({ limitL: 900, collectedL: n * 1.37, assignedL: n * 2.71, newL: n * 0.63 });
    assert.ok(a + b + c === total && c >= 0 && b >= 0, String(n));
  }
});
