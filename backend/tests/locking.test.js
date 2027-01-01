// A dustbin given to a driver stays with that driver until it is collected.
import { test, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { db, decide, loginAs, stop, PASSWORD } from "./helpers.js";
const { runSensorUpdate } = await import("../services/sensorService.js");

after(stop);
const boss = await loginAs("boss", "handler");
const drivers = {};
for (const id of ["D1", "D2", "D3"]) {
  await boss("PUT", `/fleet/drivers/${id}`, { username: `driver-${id}`, password: PASSWORD });
  drivers[id] = await loginAs(`driver-${id}`);
}
const { D1, D2, D3 } = drivers;
const FULL = ["B003", "B004", "B005", "B011", "B014"]; // 76% or more in the sample data

beforeEach(() => boss("POST", "/reset"));

const duty = (driver, isOnline, point) => driver("PUT", "/my/duty", { isOnline, ...(!isOnline && { type: "shiftEnded" }), ...point });
const stops = async (driver) => (await driver("GET", "/my/route")).data.stops.map((bin) => bin.id).sort();
const owners = () => Object.fromEntries(db.prepare("SELECT binId, driverId FROM assignments ORDER BY binId").all().map((row) => [row.binId, row.driverId]));
const at = (id) => {
  const { latitude, longitude } = db.prepare("SELECT latitude, longitude FROM bins WHERE id = ?").get(id);
  return { latitude, longitude };
};

test("the database refuses a second driver for the same dustbin", async () => {
  await duty(D1, true);
  const insert = () => db.prepare("INSERT INTO assignments (binId, driverId, position, assignedAt) VALUES ('B005', 'D2', 0, '')").run();
  assert.throws(insert, /UNIQUE constraint failed: assignments\.binId/);
  assert.equal(owners().B005, "D1");
});

test("simultaneous requests never give a dustbin to two drivers", async () => {
  await Promise.all([duty(D1, true), duty(D2, true), duty(D3, true)]);
  assert.deepEqual(Object.keys(owners()), FULL);
  await Promise.all(Array.from({ length: 12 }, (_, i) => boss("PUT", "/fleet/stops/B005", { driverId: `D${(i % 3) + 1}` })));
  const all = [...(await stops(D1)), ...(await stops(D2)), ...(await stops(D3))].sort();
  assert.deepEqual(all, FULL);

  // Two devices of the same driver collect the same stop: the second one is refused.
  await boss("PUT", "/fleet/stops/B005", { driverId: "D1" });
  const codes = (await Promise.all([1, 2].map(() => D1("POST", "/my/stops/B005/collect", {})))).map((res) => res.code).sort();
  assert.deepEqual(codes, [200, 409]);
});

test("a driver going online gets only unassigned dustbins", async () => {
  await duty(D1, true);
  assert.deepEqual(await stops(D1), FULL);
  await duty(D2, true);
  assert.deepEqual(await stops(D1), FULL);
  assert.deepEqual(await stops(D2), []);

  // B012 is closest to D2, who has no stops.
  await boss("PATCH", "/bins/B012/fill", { fillPercentage: 90 });
  assert.deepEqual(await stops(D2), ["B012"]);
  assert.deepEqual(await stops(D1), FULL);
});

test("going offline keeps the stops, but they can only be collected on duty", async () => {
  await duty(D1, true);
  await duty(D2, true);
  await duty(D1, false);
  assert.deepEqual(await stops(D1), FULL);
  assert.deepEqual(await stops(D2), []);
  assert.equal((await D1("POST", "/my/stops/B003/collect", {})).code, 409);
  await duty(D1, true);
  assert.equal((await D1("POST", "/my/stops/B003/collect", {})).code, 200);
  assert.deepEqual(await stops(D1), FULL); // locked until it is approved
  await decide(boss, "B003");
  assert.deepEqual(await stops(D1), FULL.filter((id) => id !== "B003"));
});

test("sensors, the simulated truck and time never move a locked dustbin", async () => {
  await duty(D1, true);
  await duty(D2, true);
  await boss("PATCH", "/bins/B012/fill", { fillPercentage: 90 });
  const before = owners();
  await boss("PATCH", "/bins/B005/fill", { fillPercentage: 0 }); // a sudden drop is not a collection here
  for (let i = 0; i < 10; i++) runSensorUpdate();
  for (const [binId, driverId] of Object.entries(before)) assert.equal(owners()[binId], driverId, binId);
  const bins = Object.fromEntries((await boss("GET", "/bins")).data.map((bin) => [bin.id, bin]));
  for (const binId of Object.keys(before)) assert.equal(bins[binId].status, "Collection Required");
  assert.equal((await boss("GET", "/collections")).data.totalCollections, 0);
});

test("the simulated truck still empties dustbins that nobody has", async () => {
  runSensorUpdate();
  assert.equal((await boss("GET", "/collections")).data.totalCollections, 3);
});

test("released stops go to another online driver, not straight back", async () => {
  await duty(D1, true);
  await boss("POST", "/fleet/stops/B005/release");
  assert.equal(owners().B005, undefined); // only D1 is online, so it waits
  await boss("PATCH", "/bins/B001/fill", { fillPercentage: 80 }); // a new bin does not bring it back either
  assert.deepEqual([owners().B001, owners().B005], ["D1", undefined]);
  await duty(D2, true);
  assert.equal(owners().B005, "D2");

  const { data } = await boss("POST", "/fleet/drivers/D1/release"); // truck breakdown
  assert.deepEqual(data.routes.D1.stops, []);
  assert.deepEqual(data.routes.D2.stops.toSorted(), ["B001", ...FULL]);
});

test("after a break the same driver can get released stops again", async () => {
  await duty(D1, true);
  await boss("POST", "/fleet/drivers/D1/release");
  assert.deepEqual(owners(), {});
  await duty(D1, false);
  await duty(D1, true);
  assert.deepEqual(await stops(D1), FULL);
});

test("the handler can give a stop to a chosen driver, but only sensibly", async () => {
  await duty(D1, true);
  await duty(D2, true);
  assert.equal((await boss("PUT", "/fleet/stops/B005", { driverId: "D2" })).code, 200);
  assert.deepEqual(await stops(D2), ["B005"]);
  assert.equal((await D1("POST", "/my/stops/B005/collect", {})).code, 403); // no longer theirs
  assert.equal((await boss("PUT", "/fleet/stops/B005", { driverId: "D3" })).code, 409); // offline
  assert.equal((await boss("PUT", "/fleet/stops/B005", { driverId: "D9" })).code, 404);
  assert.equal((await boss("PUT", "/fleet/stops/B001", { driverId: "D2" })).code, 409); // not full
  assert.equal((await boss("POST", "/fleet/stops/B001/release")).code, 409); // nobody has it
  assert.equal(owners().B005, "D2");
});

test("a cancelled, deleted or approved stop leaves the route", async () => {
  await duty(D1, true);
  await boss("PATCH", "/bins/B003/status", { status: "Pending" });
  await boss("DELETE", "/bins/B014");
  await D1("POST", "/my/stops/B011/collect", {});
  await decide(boss, "B011");
  const { data } = await D1("GET", "/my/route");
  assert.deepEqual(data.stops.map((bin) => bin.id).sort(), ["B004", "B005"]);
  assert.deepEqual(data.done, ["B011"]);
});

test("deleting a driver shares out their stops", async () => {
  await duty(D1, true);
  await duty(D3, true);
  await boss("DELETE", "/fleet/drivers/D3");
  assert.deepEqual(await stops(D1), FULL);
  await boss("POST", "/fleet/drivers/D1/release");
  await duty(D2, true);
  assert.deepEqual(await stops(D2), FULL);
});

test("more than 100 m away: the driver must confirm and the handler sees it", async () => {
  await duty(D1, true, at("B005"));
  assert.equal((await D1("POST", "/my/stops/B005/collect", at("B005"))).code, 200);

  const far = await D1("POST", "/my/stops/B003/collect", at("B004"));
  assert.deepEqual([far.code, far.data.code], [409, "farAway"]);
  assert.ok(far.data.distanceM > 2000);
  assert.ok((await stops(D1)).includes("B003")); // nothing happened yet
  // Leaving the position out does not avoid the question: it was live a moment ago.
  assert.equal((await D1("POST", "/my/stops/B003/collect", {})).code, 409);

  assert.equal((await D1("POST", "/my/stops/B003/collect", { ...at("B004"), confirmed: true })).code, 200);
  const [check] = (await boss("GET", "/reviews")).data.verifications.filter((item) => item.state === "review");
  assert.deepEqual([check.binId, check.driverName, check.distanceM, check.reason], ["B003", "Asha Patil", far.data.distanceM, "farAway"]);
});

test("collections from an older version that were far away can still be checked", async () => {
  db.exec("INSERT INTO completedStops (binId, location, driverId, completedAt, distanceM, needsCheck) VALUES ('B003', 'X', 'D1', '2026-12-31T00:00:00.000Z', 900, 1)");
  const { toCheck } = (await boss("GET", "/fleet")).data;
  assert.deepEqual(toCheck.map((stop) => [stop.binId, stop.distanceM]), [["B003", 900]]);
  await boss("POST", `/fleet/checks/${toCheck[0].number}`);
  assert.deepEqual((await boss("GET", "/fleet")).data.toCheck, []);
});

test("99 m is near and 101 m is far", async () => {
  await duty(D1, true);
  const north = (id, metres) => ({ ...at(id), latitude: at(id).latitude + metres / 111_195 });
  assert.equal((await D1("POST", "/my/stops/B003/collect", north("B003", 101))).code, 409);
  assert.equal((await D1("POST", "/my/stops/B003/collect", north("B003", 99))).code, 200);
});

test("progress starts again with a new trip", async () => {
  await duty(D1, true);
  for (const id of FULL) {
    await D1("POST", `/my/stops/${id}/collect`, {});
    await decide(boss, id);
  }
  assert.equal((await D1("GET", "/my/route")).data.done.length, 5);
  await boss("PATCH", "/bins/B001/fill", { fillPercentage: 90 });
  const { data } = await D1("GET", "/my/route");
  assert.deepEqual([data.done, data.stops.map((bin) => bin.id)], [[], ["B001"]]);
});
