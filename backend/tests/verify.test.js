// "Mark as collected" is only a claim: the sensor or the handler decides.
import { test, after, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";
import { db, loginAs, send, stop, PASSWORD } from "./helpers.js";
const { judge } = await import("../services/verificationRules.js");
const { tick } = await import("../services/watchService.js");

after(stop);
const boss = await loginAs("boss", "handler");
const drivers = {};
for (const id of ["D1", "D2"]) {
  await boss("PUT", `/fleet/drivers/${id}`, { username: `driver-${id}`, password: PASSWORD });
  drivers[id] = await loginAs(`driver-${id}`);
}
const { D1, D2 } = drivers;
const LIMITS = { verifiedMax: 15, partlyMax: 30, minDrop: 20 };

beforeEach(async (context) => {
  mock.timers.enable({ apis: ["Date"], now: Date.now() });
  context.after(() => mock.timers.reset());
  db.exec("DELETE FROM settings");
  await boss("DELETE", "/bins/B005/sensor");
  await boss("POST", "/reset");
  await D1("PUT", "/my/duty", { isOnline: true });
});

const at = (id, metres = 0) => {
  const { latitude, longitude } = db.prepare("SELECT latitude, longitude FROM bins WHERE id = ?").get(id);
  return { latitude: latitude + metres / 111_195, longitude };
};
const collect = (id, body = at(id), driver = D1) => driver("POST", `/my/stops/${id}/collect`, body);
const empty = (id, level) => boss("POST", `/bins/${id}/simulate-empty`, { level });
const seconds = (n) => { for (let i = 0; i < n; i += 5) { mock.timers.tick(5000); tick(); } };
const status = async (id) => (await boss("GET", `/bins/${id}`)).data.status;
const owner = (id) => db.prepare("SELECT driverId FROM assignments WHERE binId = ?").get(id)?.driverId;
const reviews = async () => (await boss("GET", "/reviews")).data;
const decide = async (id, approve, reason = "Looked at the photo") => boss("POST", `/reviews/${(await reviews()).verifications.find((v) => v.binId === id).number}`, { approve, reason });
const log = () => db.prepare("SELECT binId, result, reason, actor FROM decisions ORDER BY number").all().map((row) => ({ ...row }));

// ---- The rules alone ----

test("the 15% and 30% limits and the drop of 20 points, to the decimal", () => {
  const verdict = (baseline, ...levels) => judge({ baseline, levels }, LIMITS).state;
  assert.equal(verdict(90, 15, 15, 15), "verified");
  assert.equal(verdict(90, 15.1, 15.1, 15.1), "partly");
  assert.equal(verdict(90, 30, 30, 30), "partly");
  assert.equal(verdict(90, 30.1, 30.1, 30.1), "rejected");
  assert.equal(verdict(35, 15, 15, 15), "verified"); // a drop of exactly 20
  assert.equal(verdict(34.9, 15, 15, 15), "review");
  assert.equal(verdict(49, 30, 30, 30), "review"); // 19
  assert.equal(verdict(50, 30, 30, 30), "partly");
  assert.equal(verdict(100, 0, 0, 0), "verified");
});

test("the median of exactly 3 readings decides, so one strange reading does not", () => {
  assert.deepEqual(judge({ baseline: 90, levels: [5, 95, 6] }, LIMITS), { state: "verified", level: 6, reason: null });
  assert.equal(judge({ baseline: 90, levels: [90, 5, 88] }, LIMITS).state, "rejected");
  for (const levels of [[], [5], [5, 5]]) assert.equal(judge({ baseline: 90, levels }, LIMITS), null);
});

// ---- The whole way, with simulated sensors ----

test("marking sets Verifying, keeps the lock, and records nothing yet", async () => {
  const { code, data } = await collect("B005");
  assert.deepEqual([code, data.status, data.fillPercentage], [200, "Verifying", 95]);
  assert.equal(owner("B005"), "D1");
  assert.equal((await boss("GET", "/collections")).data.totalCollections, 0);
  assert.deepEqual((await D1("GET", "/my/route")).data.done, []);
  assert.equal((await collect("B005")).data.code, "beingChecked"); // pressing twice does nothing more
});

test("an emptied bin is verified after 3 new readings, not before", async () => {
  await collect("B005");
  await empty("B005", 5);
  seconds(20);
  assert.equal(await status("B005"), "Verifying");
  seconds(20);
  assert.equal(await status("B005"), "Collected");
  assert.equal(owner("B005"), undefined);
  assert.deepEqual((await D1("GET", "/my/route")).data.done, ["B005"]);
  const { recent } = (await boss("GET", "/collections")).data;
  assert.deepEqual([recent[0].binId, recent[0].fillPercentage], ["B005", 95]);
  assert.deepEqual(log().at(-1), { binId: "B005", result: "verified", reason: null, actor: "sensor" });
});

test("emptying before pressing the button counts too", async () => {
  await empty("B005", 8);
  assert.equal(await status("B005"), "Collection Required"); // the sensor alone never finishes a driver's stop
  await collect("B005");
  seconds(45);
  assert.equal(await status("B005"), "Collected");
});

test("readings from before the button never count", async () => {
  await empty("B005", 5);
  for (let i = 0; i < 5; i++) await empty("B005", 5);
  await collect("B005");
  assert.equal(await status("B005"), "Verifying");
});

test("a full bin is rejected and stays with the driver, who can try again", async () => {
  await collect("B005");
  seconds(45);
  assert.deepEqual([await status("B005"), owner("B005")], ["Collection Required", "D1"]);
  assert.equal(log().at(-1).result, "rejected");
  const route = (await D1("GET", "/my/route")).data;
  assert.equal(route.rejected.B005.level, 95); // the driver is told why
  await empty("B005", 3);
  await collect("B005");
  seconds(45);
  assert.equal(await status("B005"), "Collected");
});

test("Partly collected: locked until the handler approves or rejects", async () => {
  await collect("B005");
  await empty("B005", 25);
  seconds(45);
  assert.deepEqual([await status("B005"), owner("B005")], ["Partly collected", "D1"]);
  seconds(600);
  assert.equal(await status("B005"), "Partly collected"); // time never decides
  assert.equal((await boss("PUT", "/fleet/stops/B005", { driverId: "D2" })).code, 409);
  await decide("B005", false);
  assert.deepEqual([await status("B005"), owner("B005")], ["Collection Required", "D1"]);

  await collect("B005");
  seconds(45);
  assert.equal((await decide("B005", true)).code, 200);
  assert.deepEqual([await status("B005"), owner("B005")], ["Collected", undefined]);
  assert.equal((await boss("GET", "/bins/B005")).data.fillPercentage, 25); // what is left is still there
  assert.deepEqual(log().map((row) => row.result), ["partly", "rejected", "partly", "approved"]);
});

test("approving a partly collected stop keeps what is left, also when it has risen since", async () => {
  await collect("B005");
  await empty("B005", 25);
  seconds(45);
  await boss("PATCH", "/bins/B005/fill", { fillPercentage: 34 });
  await decide("B005", true);
  const { status: now, fillPercentage } = (await boss("GET", "/bins/B005")).data;
  assert.deepEqual([now, fillPercentage], ["Collected", 34]);
});

test("the drop is measured from the fullest level since the driver got the stop", async () => {
  await boss("PUT", "/bins/B001", { fillPercentage: 40, status: "Collection Required" });
  await empty("B001", 28); // only 12 points, and not above 30%
  await collect("B001");
  seconds(45);
  const { verifications } = await reviews();
  assert.deepEqual(verifications.map((v) => [v.binId, v.state, v.reason, v.baseline, v.level]), [["B001", "review", "smallDrop", 40, 28]]);
  assert.deepEqual([await status("B001"), owner("B001")], ["Verifying", "D1"]);
});

// ---- When the sensor or GPS cannot decide ----

test("no GPS or GPS more than 100 m away: only the handler can approve, however empty the bin is", async () => {
  await empty("B003", 2);
  await collect("B003", {});
  assert.equal((await collect("B004", at("B004", 101))).data.code, "farAway"); // asked first, as before
  await empty("B004", 2);
  await collect("B004", { ...at("B004", 101), confirmed: true });
  seconds(120);
  const { verifications } = await reviews();
  assert.deepEqual(verifications.map((v) => [v.binId, v.reason, v.distanceM]).sort(), [["B003", "noGps", null], ["B004", "farAway", 101]]);
  assert.equal(await status("B003"), "Verifying");
  await decide("B004", true);
  assert.equal(await status("B004"), "Collected");
  await decide("B003", false);
  assert.deepEqual([await status("B003"), owner("B003")], ["Collection Required", "D1"]);
});

test("99 m is close enough", async () => {
  await empty("B003", 2);
  await collect("B003", at("B003", 99));
  seconds(45);
  assert.equal(await status("B003"), "Collected");
});

test("a real sensor: 3 new readings verify it, and old ones do not", async () => {
  const { key } = (await boss("PUT", "/bins/B005/sensor", { emptyCm: 120, fullCm: 20 })).data;
  const measure = (distanceCm) => { mock.timers.tick(20_000); tick(); return send("POST", "/ingest/readings", { body: { distanceCm }, headers: { "X-Device-Key": key } }); };
  await measure(25); // 95%
  await measure(112); // emptied, before the button
  await measure(112);
  await collect("B005");
  await measure(112);
  await measure(111);
  assert.equal(await status("B005"), "Verifying");
  await measure(112);
  assert.equal(await status("B005"), "Collected");
});

test("the sensor stops: after 5 minutes the handler decides, never the clock", async () => {
  const { key } = (await boss("PUT", "/bins/B005/sensor", { emptyCm: 120, fullCm: 20 })).data;
  const measure = (distanceCm) => { mock.timers.tick(20_000); return send("POST", "/ingest/readings", { body: { distanceCm }, headers: { "X-Device-Key": key } }); };
  await measure(25);
  await collect("B005");
  await measure(118); await measure(118); // 2 good readings are not enough
  seconds(240);
  assert.equal((await reviews()).verifications[0].state, "waiting");
  seconds(30);
  const [found] = (await reviews()).verifications;
  assert.deepEqual([found.state, found.reason], ["review", "timeout"]);
  seconds(3600);
  await measure(118); await measure(118); // coming back later does not approve it either
  assert.equal(await status("B005"), "Verifying");
  assert.equal((await boss("PUT", "/bins/B005", { location: "Dadar" })).data.status, "Verifying");
  await decide("B005", true);
  assert.equal(await status("B005"), "Collected");
});

test("an offline sensor sends it to the handler at once", async () => {
  await boss("PUT", "/bins/B005/sensor", { emptyCm: 120, fullCm: 20 });
  await collect("B005");
  assert.deepEqual((await reviews()).verifications.map((v) => [v.state, v.reason]), [["review", "sensorOffline"]]);
});

// ---- The handler ----

test("the handler can change every limit, and only to sensible values", async () => {
  assert.equal((await boss("PUT", "/settings", { verifiedMax: 30, partlyMax: 20 })).data.code, "badSetting");
  for (const bad of [{ minDrop: -1 }, { gpsMetres: "50" }, { verifyMinutes: 0 }, { verifiedMax: null }]) {
    assert.equal((await boss("PUT", "/settings", bad)).code, 400, JSON.stringify(bad));
  }
  const { data } = await boss("PUT", "/settings", { verifiedMax: 25, partlyMax: 40, minDrop: 10, gpsMetres: 300, verifyMinutes: 2 });
  assert.deepEqual([data.limits.verifiedMax, data.limits.gpsMetres], [25, 300]);
  await empty("B003", 22);
  assert.equal((await collect("B003", at("B003", 250))).code, 200);
  seconds(45);
  assert.equal(await status("B003"), "Collected");
});

test("releasing also ends the check", async () => {
  await collect("B005");
  await boss("POST", "/fleet/stops/B005/release");
  assert.deepEqual([await status("B005"), owner("B005")], ["Collection Required", undefined]);
  await collect("B003");
  assert.equal((await boss("PATCH", "/bins/B003/status", { status: "Pending" })).data.code, "beingChecked");
  await boss("POST", "/fleet/stops/B003/release");
  await collect("B004");
  await boss("DELETE", "/fleet/drivers/D1"); // D1 is a sample driver: the reset brings it back
  assert.deepEqual([await status("B003"), await status("B004")], ["Collection Required", "Collection Required"]);
  assert.deepEqual((await reviews()).verifications, []);
  assert.deepEqual(log().map((row) => [row.binId, row.result]), [["B005", "released"], ["B003", "released"], ["B004", "released"]]);
  seconds(400); // nothing left to finish
  await boss("POST", "/reset");
  await boss("PUT", "/fleet/drivers/D1", { username: "driver-D1", password: PASSWORD });
  drivers.D1 = null;
});

test("the handler must give a reason, and the log and the driver show it", async () => {
  const mine = await loginAs("driver-D1");
  await mine("PUT", "/my/duty", { isOnline: true });
  await collect("B005", {}, mine);
  const [{ number }] = (await reviews()).verifications;
  for (const reason of [undefined, "", "  ", "ok", 5, "x".repeat(201)]) {
    assert.equal((await boss("POST", `/reviews/${number}`, { approve: false, reason })).data.code, "needsReason", String(reason));
  }
  assert.equal(await status("B005"), "Verifying");
  await boss("POST", `/reviews/${number}`, { approve: false, reason: "  Photo shows a full bin " });
  const [latest] = (await reviews()).log;
  assert.deepEqual([latest.result, latest.reason, latest.note, latest.actor], ["rejected", "noGps", "Photo shows a full bin", "boss"]);
  assert.equal((await mine("GET", "/my/route")).data.rejected.B005.note, "Photo shows a full bin");
});

test("a stop that still waits for the sensor cannot be approved or rejected", async () => {
  const mine = await loginAs("driver-D1");
  await mine("PUT", "/my/duty", { isOnline: true });
  await collect("B005", at("B005"), mine);
  const [{ number, state }] = (await reviews()).verifications;
  assert.equal(state, "waiting");
  for (const approve of [true, false]) {
    const answer = await boss("POST", `/reviews/${number}`, { approve, reason: "I am in a hurry" });
    assert.deepEqual([answer.code, answer.data.code], [409, "notInReview"]);
  }
  for (const choice of ["Pending", "Collection Required"]) {
    assert.equal((await boss("PATCH", "/bins/B005/status", { status: choice })).data.code, "beingChecked");
    assert.equal((await boss("PUT", "/bins/B005", { status: choice })).data.code, "beingChecked");
  }
  assert.deepEqual([await status("B005"), owner("B005")], ["Verifying", "D1"]);
  assert.equal((await boss("PUT", "/bins/B005", { location: "Dadar" })).code, 200); // other changes are fine
});

test("only the handler decides, once, and sees the log", async () => {
  const mine = await loginAs("driver-D1");
  await mine("PUT", "/my/duty", { isOnline: true });
  await collect("B005", {}, mine);
  const [{ number }] = (await reviews()).verifications;
  assert.equal((await mine("POST", `/reviews/${number}`, { approve: true, reason: "me" })).code, 403);
  assert.equal((await mine("POST", "/bins/B005/simulate-empty", { level: 5 })).code, 403);
  assert.equal((await boss("POST", `/reviews/${number}`, { approve: "yes", reason: "Fine" })).code, 400);
  const codes = (await Promise.all([1, 2].map(() => boss("POST", `/reviews/${number}`, { approve: true, reason: "Fine" })))).map((res) => res.code).sort();
  assert.deepEqual(codes, [200, 409]);
  const [latest] = (await reviews()).log;
  assert.deepEqual([latest.result, latest.actor, latest.binId, latest.driverName], ["approved", "boss", "B005", "Asha Patil"]);
});

test("the demo button never touches a real sensor", async () => {
  await boss("PUT", "/bins/B005/sensor", { emptyCm: 120, fullCm: 20 });
  assert.equal((await empty("B005", 5)).data.code, "realSensor");
  assert.equal((await empty("B003", 101)).code, 400);
});
