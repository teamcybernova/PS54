// Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { lastSeen, onLiveMap } from "./fleet.js";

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
