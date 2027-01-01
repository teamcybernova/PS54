// Truck capacity, trips, stop and shift limits.
import { test, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { db, decide, loginAs, stop, PASSWORD } from "./helpers.js";
import { assignRoutesToOnlineDrivers } from "../services/dispatch.js";
import { tick } from "../services/watchService.js";

after(stop);
const boss = await loginAs("boss", "handler");
await boss("PUT", "/fleet/drivers/D1", { username: "asha", password: PASSWORD });
await boss("PUT", "/fleet/drivers/D2", { username: "ravi", password: PASSWORD });
const D1 = await loginAs("asha");
const D2 = await loginAs("ravi");

const duty = (who, isOnline) => who("PUT", "/my/duty", { isOnline, ...(!isOnline && { type: "shiftEnded" }) });
const fleet = async () => (await boss("GET", "/fleet")).data;
const stopsOf = async (id) => (await fleet()).routes[id].stops.toSorted();
const loadOf = async (id) => (await fleet()).drivers.find((driver) => driver.id === id).load;
const waiting = async () => Object.fromEntries((await fleet()).waiting.map(({ binId, reason }) => [binId, reason]));
const volume = (capacityL, more, id = "T1") => boss("PUT", `/fleet/trucks/${id}`, { capacityL, ...more });
const DEPOT = { latitude: 18.984, longitude: 72.843 };
const at = async (id) => { const { latitude, longitude } = (await boss("GET", `/bins/${id}`)).data; return { latitude, longitude }; };

// The sample has 5 bins that need collection: B003 90, B004 78, B005 95, B011 82, B014 88. All hold 240 litres.
beforeEach(async () => {
  await boss("POST", "/reset");
  await boss("POST", "/fleet/reset");
  await boss("PUT", "/settings", { topUpKm: 0 });
  db.exec("UPDATE drivers SET lat = 18.984, lng = 72.843"); // everybody at the depot
});

// ---- The plain rules ----

const driver = (id, lat, lng, more) => ({ id, isOnline: true, lat, lng, ...more });
const bin = (id, latitude, longitude, fillPercentage = 80, more) => ({ id, latitude, longitude, fillPercentage, ...more });
const litres = (item) => item.fillPercentage; // 100 litres each
const plan = (drivers, bins, more) => assignRoutesToOnlineDrivers(drivers, bins, { loadOf: litres, ...more });

test("the load stays within the limit, and the next bin that fits is taken", () => {
  const { routes, reasons } = plan([driver("A", 0, 0, { limitL: 130 })], [bin("X", 0, 0, 90), bin("Y", 0, 0, 80), bin("Z", 0, 0, 40)]);
  assert.deepEqual(routes.A.toSorted(), ["X", "Z"]); // exactly 130
  assert.equal(reasons.Y.reason, "nextTrip");
});

test("what is already in the truck counts, and compaction makes a bin smaller", () => {
  assert.deepEqual(plan([driver("A", 0, 0, { limitL: 100, usedL: 30 })], [bin("X", 0, 0, 80)]).routes.A, []);
  assert.deepEqual(plan([driver("A", 0, 0, { limitL: 100, usedL: 30, compaction: 2 })], [bin("X", 0, 0, 80)]).routes.A, ["X"]);
});

test("a full driver is skipped for one further away", () => {
  const { routes } = plan([driver("A", 0, 0, { limitL: 50 }), driver("B", 0, 0.2)], [bin("X", 0, 0, 80)]);
  assert.deepEqual(routes, { A: [], B: ["X"] });
});

test("overdue first, then the fullest", () => {
  const { routes } = plan([driver("A", 0, 0, { maxStops: 1 })], [bin("X", 0, 0, 99), bin("OLD", 0, 0, 80, { isOverdue: true })]);
  assert.deepEqual(routes.A, ["OLD"]);
});

test("the load at arrival is used", () => {
  const minutes = () => 10;
  const loadOf = (item, wait) => item.fillPercentage + wait; // one litre every minute
  assert.deepEqual(plan([driver("A", 0, 0, { limitL: 90 })], [bin("X", 0, 0, 80)], { minutes, loadOf }).routes.A, ["X"]);
  assert.deepEqual(plan([driver("A", 0, 0, { limitL: 89 })], [bin("X", 0, 0, 80)], { minutes, loadOf }).routes.A, []);
});

test("shift time: driving, emptying and the way back must fit", () => {
  const minutes = () => 10;
  const options = { minutes, stopMinutes: 5, end: { latitude: 0, longitude: 0 } };
  assert.deepEqual(plan([driver("A", 0, 0, { minutesLeft: 25 })], [bin("X", 0, 0.1)], options).routes.A, ["X"]);
  const { routes, reasons } = plan([driver("A", 0, 0, { minutesLeft: 24 })], [bin("X", 0, 0.1)], options);
  assert.deepEqual([routes.A, reasons.X.reason], [[], "shiftLimit"]);
});

test("later trips: every bin of the same trip fits into an empty truck", () => {
  const bins = [90, 85, 80, 75, 70].map((fill, i) => bin("X" + i, 0, 0, fill));
  const { routes, later, reasons } = plan([driver("A", 0, 0, { limitL: 170 })], bins);
  assert.deepEqual(routes.A.toSorted(), ["X0", "X2"]);
  assert.deepEqual(later.A.map((trip) => trip.toSorted()), [["X1", "X3"], ["X4"]]);
  assert.deepEqual([reasons.X4.reason, reasons.X4.trip], ["nextTrip", 3]);
});

test("why a bin waits", () => {
  const reason = (drivers, more) => plan(drivers, [bin("X", 0, 0, 80)], more).reasons.X.reason;
  assert.equal(reason([]), "noDriver");
  assert.equal(reason([driver("A", 0, 0, { limitL: 79 })]), "tooBig");
  assert.equal(reason([driver("A", 0, 0, { maxStops: 0 })]), "stopLimit");
  assert.equal(reason([driver("A", 0, 0, { limitL: null })]), "noVolume");
  assert.equal(reason([driver("A", 0, 0)], { avoid: { X: "A" } }), "released");
  assert.equal(plan([driver("A", 0, 0)], [bin("X", NaN, 0)]).reasons.X.reason, "badPlace");
});

test("bins near a route are added when they fit, but no route is started for them", () => {
  const extra = [bin("NEAR", 0, 0.012, 50), bin("BIG", 0, 0.011, 70), bin("FAR", 0, 0.1, 50)];
  const { routes } = plan([driver("A", 0, 0, { limitL: 140 }), driver("B", 0, 0.1)], [bin("X", 0, 0.01, 80)], { extra, topUpKm: 0.5 });
  assert.deepEqual([routes.A.toSorted(), routes.B], [["NEAR", "X"], []]);
});

// ---- With the database ----

test("collected and assigned together stay within 90% of the volume", async () => {
  await volume(500); // 450 usable: B005 is 228 and B003 is 216, together 444
  await duty(D1, true);
  assert.deepEqual(await stopsOf("D1"), ["B003", "B005"]);
  assert.deepEqual(await waiting(), { B014: "nextTrip", B011: "nextTrip", B004: "nextTrip" });
  const load = await loadOf("D1");
  assert.deepEqual([load.collectedL, load.assignedL, load.limitL, load.capacityL], [0, 444, 450, 500]);
  const { nextTrips } = await fleet();
  assert.deepEqual(nextTrips.D1.flat().toSorted(), ["B004", "B011", "B014"]);
});

test("the size of a dustbin and the compaction change its load", async () => {
  await boss("PUT", "/bins/B005", { sizeL: 1100 });
  await volume(500);
  await duty(D1, true);
  assert.equal((await waiting()).B005, "tooBig");
  await duty(D1, false);
  await boss("POST", "/fleet/drivers/D1/release");
  await volume(500, { compaction: 5 });
  await duty(D1, true);
  assert.equal((await stopsOf("D1")).length, 5);
});

// The driver presses the button, empties the dustbin to this level, and the sensor reports it 3 times.
async function collect(id, level) {
  await D1("POST", `/my/stops/${id}/collect`, await at(id));
  await boss("POST", `/bins/${id}/simulate-empty`, { level });
  for (let i = 0; i < 3; i++) db.prepare("INSERT INTO readings (binId, level, source, at) VALUES (?, ?, 'simulated', ?)").run(id, level, new Date().toISOString());
  tick();
}

test("only the amount that was really removed is added", async () => {
  await duty(D1, true);
  await collect("B005", 10); // 95 -> 10 of 240 litres
  assert.equal((await loadOf("D1")).collectedL, 204);
  await collect("B003", 25); // partly: 90 -> 25
  assert.equal((await loadOf("D1")).collectedL, 360);
  await decide(boss, "B003"); // approving adds nothing more
  assert.equal((await loadOf("D1")).collectedL, 360);
  await collect("B014", 40); // rejected, but 48 points are in the truck
  assert.equal((await loadOf("D1")).collectedL, 475.2);
  await collect("B014", 0); // the rest
  assert.equal((await loadOf("D1")).collectedL, 571.2);
});

test("while a stop is being checked, its waste still counts as assigned", async () => {
  await volume(500);
  await duty(D1, true);
  await D1("POST", "/my/stops/B005/collect", await at("B005"));
  await boss("POST", "/bins/B005/simulate-empty", { level: 0 });
  assert.equal((await loadOf("D1")).assignedL, 444);
  assert.equal((await stopsOf("D1")).length, 2);
});

test("approved without a reading: the whole level counts as removed", async () => {
  await duty(D1, true);
  await D1("POST", "/my/stops/B005/collect", {});
  await decide(boss, "B005");
  assert.equal((await loadOf("D1")).collectedL, 228);
});

test("unloading at the depot empties the truck and starts the next trip", async () => {
  await volume(500);
  await duty(D1, true);
  for (const id of ["B003", "B005"]) { await D1("POST", `/my/stops/${id}/collect`, {}); await decide(boss, id); }
  const before = (await D1("GET", "/my/route")).data;
  assert.deepEqual([before.stops.length, before.mustUnload, before.load.collectedL], [0, true, 444]);

  const far = await D1("POST", "/my/unload", await at("B005"));
  assert.equal(far.data.unloaded, false);
  assert.equal((await loadOf("D1")).collectedL, 444); // the handler must confirm
  assert.equal((await fleet()).trucks.find((truck) => truck.id === "T1").unloadAskedAt !== null, true);

  assert.equal((await D1("POST", "/my/unload", DEPOT)).data.unloaded, true);
  assert.equal((await loadOf("D1")).collectedL, 0);
  assert.equal((await stopsOf("D1")).length, 2); // the next trip
});

test("the handler can confirm the unloading, and it is in the log", async () => {
  await duty(D1, true);
  await D1("POST", "/my/stops/B005/collect", {});
  await decide(boss, "B005");
  await D1("POST", "/my/unload", {});
  assert.equal((await D1("POST", "/fleet/trucks/T1/unloaded")).code, 403);
  assert.equal((await boss("POST", "/fleet/trucks/T1/unloaded")).code, 200);
  assert.equal((await loadOf("D1")).collectedL, 0);
  const [entry] = (await boss("GET", "/reviews")).data.log;
  assert.deepEqual([entry.result, entry.actor], ["unloaded", "boss"]);
});

test("a stop checked before the unloading does not fill the empty truck again", async () => {
  await duty(D1, true);
  await D1("POST", "/my/stops/B005/collect", {});
  await D1("POST", "/my/unload", DEPOT);
  await decide(boss, "B005");
  assert.equal((await loadOf("D1")).collectedL, 0);
});

test("at most so many stops in one shift, finished ones included", async () => {
  await boss("PUT", "/fleet/drivers/D1", { maxStops: 2 });
  await duty(D1, true);
  assert.deepEqual(await stopsOf("D1"), ["B003", "B005"]);
  await D1("POST", "/my/stops/B005/collect", {});
  await decide(boss, "B005");
  assert.deepEqual(await stopsOf("D1"), ["B003"]);
  assert.equal((await waiting()).B014, "stopLimit");
});

test("the shift time limits the route, and a new shift starts after a long break", async () => {
  await boss("PUT", "/fleet/drivers/D1", { shiftMinutes: 60 });
  await duty(D1, true);
  const first = (await stopsOf("D1")).length;
  assert.ok(first > 0 && first < 5, String(first));
  assert.ok((await loadOf("D1")).minutes <= 60);
  await duty(D1, false);
  await boss("POST", "/fleet/drivers/D1/release");
  db.prepare("UPDATE drivers SET shiftStartedAt = ?, offDutyAt = ?").run(new Date(Date.now() - 100 * 60_000).toISOString(), new Date(Date.now() - 60 * 60_000).toISOString());
  await duty(D1, true); // one hour of break: still the same shift, and its time is over
  assert.deepEqual([await stopsOf("D1"), (await waiting()).B005], [[], "shiftLimit"]);
  await duty(D1, false);
  db.prepare("UPDATE drivers SET offDutyAt = ?").run(new Date(Date.now() - 7 * 3_600_000).toISOString());
  await duty(D1, true);
  assert.equal((await stopsOf("D1")).length, first);
});

test("the handler can start a new shift for a driver", async () => {
  await boss("PUT", "/fleet/drivers/D1", { maxStops: 1 });
  await duty(D1, true);
  await D1("POST", "/my/stops/B005/collect", {});
  await decide(boss, "B005");
  assert.deepEqual(await stopsOf("D1"), []);
  await boss("POST", "/fleet/drivers/D1/new-shift");
  assert.equal((await stopsOf("D1")).length, 1);
});

test("a move by the handler is refused when it does not fit", async () => {
  await volume(500, {}, "T2");
  await duty(D1, true);
  await duty(D2, true);
  const move = (binId) => boss("PUT", `/fleet/stops/${binId}`, { driverId: "D2" });
  const codes = [await move("B005"), await move("B003"), await move("B014")].map(({ code, data }) => [code, data.code]);
  assert.deepEqual(codes, [[200, undefined], [200, undefined], [409, "loadLimit"]]);
  assert.deepEqual([await stopsOf("D1"), await stopsOf("D2")], [["B004", "B011", "B014"], ["B003", "B005"]]);
});

test("simultaneous moves never overfill a truck or give a bin to two drivers", async () => {
  await volume(500, {}, "T2");
  await duty(D1, true);
  await duty(D2, true);
  const ids = ["B003", "B004", "B005", "B011", "B014"];
  const results = await Promise.all(ids.flatMap((id) => [
    boss("PUT", `/fleet/stops/${id}`, { driverId: "D2" }), boss("PUT", `/fleet/stops/${id}`, { driverId: "D1" }), boss("PUT", `/fleet/stops/${id}`, { driverId: "D2" }),
  ]));
  assert.ok(results.some(({ code }) => code === 409));
  const { assignedL, collectedL, limitL } = await loadOf("D2");
  assert.ok(assignedL + collectedL <= limitL);
  const all = [...await stopsOf("D1"), ...await stopsOf("D2")];
  assert.equal(new Set(all).size, all.length);
});

test("a change that would overfill the truck is refused", async () => {
  await duty(D1, true); // 1039.2 litres
  assert.equal((await volume(1000)).data.code, "loadLimit");
  assert.equal((await boss("PUT", "/bins/B005", { sizeL: 1100 })).data.code, "loadLimit");
  assert.equal((await volume(1155)).code, 200);
});

test("volumes are checked, and a truck without one cannot go on duty", async () => {
  assert.equal((await boss("POST", "/fleet/trucks", { plate: "NEW-1" })).data.code, "needsVolume");
  for (const capacityL of [0, -5, "2000", 100_001, null]) assert.equal((await volume(capacityL)).code, 400);
  for (const compaction of [0.5, 11, "2"]) assert.equal((await volume(2000, { compaction })).code, 400);
  for (const sizeL of [0, 20_001, "240"]) assert.equal((await boss("PUT", "/bins/B001", { sizeL })).code, 400);
  const made = await boss("POST", "/fleet/trucks", { plate: "NEW-2", type: "tipper", capacityL: 4500 });
  assert.deepEqual([made.data.type, made.data.capacityL, made.data.compaction], ["tipper", 4500, 1]);
  db.exec("UPDATE trucks SET capacityL = NULL WHERE id = 'T1'"); // a truck from an older version
  assert.equal((await duty(D1, true)).data.code, "needsVolume");
});

test("Medium bins close to a route are collected on the way", async () => {
  db.exec("DELETE FROM settings WHERE name = 'topUpKm'"); // the normal 0.5 km
  await duty(D1, true);
  assert.deepEqual(await stopsOf("D1"), ["B003", "B004", "B005", "B011", "B014", "B015"]); // B015 is beside B003
  const statuses = db.prepare("SELECT DISTINCT status FROM bins JOIN assignments ON binId = id").all();
  assert.deepEqual(statuses.map((row) => row.status), ["Collection Required"]);
});

test("a late confirmation keeps what was collected after the unloading", async () => {
  await volume(500);
  await duty(D1, true);
  await collect("B005", 0); // 228 litres
  await D1("POST", "/my/unload", {});
  await collect("B003", 0); // 216 litres, after the unloading
  assert.equal((await loadOf("D1")).collectedL, 444);
  await boss("POST", "/fleet/trucks/T1/unloaded");
  const load = await loadOf("D1");
  assert.equal(load.collectedL, 216);
  assert.ok(load.collectedL + load.assignedL <= 450);
});

test("a stop pressed before the unloading and decided before the confirmation is not kept", async () => {
  await duty(D1, true);
  await D1("POST", "/my/stops/B005/collect", {});
  await D1("POST", "/my/unload", {});
  await decide(boss, "B005");
  await boss("POST", "/fleet/trucks/T1/unloaded");
  assert.equal((await loadOf("D1")).collectedL, 0);
});

test("waste that arrives between two tries counts too", async () => {
  await duty(D1, true);
  await collect("B005", 45); // 95 -> 45: 120 litres
  await boss("PATCH", "/bins/B005/fill", { fillPercentage: 90 });
  await collect("B005", 0); // 90 -> 0: 216 litres
  assert.equal((await loadOf("D1")).collectedL, 336);
});

test("a truck above its limit can still get another plate or more volume, but not less", async () => {
  await volume(500);
  await duty(D1, true);
  for (const id of ["B003", "B005"]) await boss("PATCH", `/bins/${id}/fill`, { fillPercentage: 100 });
  assert.equal((await loadOf("D1")).assignedL, 480); // the limit is 450
  assert.equal((await boss("PUT", "/fleet/trucks/T1", { plate: "NEW 9" })).code, 200);
  assert.equal((await volume(520)).code, 200);
  assert.equal((await volume(510)).code, 409);
});

test("the driver sees every later trip with its places, for the links to the map", async () => {
  await volume(300); // one full dustbin for each trip
  await duty(D1, true);
  const { stops, laterTrips, nextTrip } = (await D1("GET", "/my/route")).data;
  assert.equal(stops.length, 1);
  assert.equal(laterTrips.length, 4);
  assert.equal(nextTrip, laterTrips[0].length);
  const ids = [stops, ...laterTrips].flat().map((bin) => bin.id).sort();
  assert.deepEqual(ids, ["B003", "B004", "B005", "B011", "B014"]);
  const [[first]] = laterTrips;
  assert.deepEqual(Object.keys(first).sort(), ["id", "latitude", "location", "longitude"]);
  assert.deepEqual(laterTrips.map((trip) => trip.map((bin) => bin.id)), (await fleet()).nextTrips.D1); // in the planned order
});
