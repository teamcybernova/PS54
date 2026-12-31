// "Can't collect", offline handover, actions that were sent late, and overdue dustbins.
import { test, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { base, db, decide, loginAs, stop, PASSWORD } from "./helpers.js";
import { tick } from "../services/watchService.js";

after(stop);
const boss = await loginAs("boss", "handler");
await boss("PUT", "/fleet/drivers/D1", { username: "asha", password: PASSWORD });
await boss("PUT", "/fleet/drivers/D2", { username: "ravi", password: PASSWORD });
const D1 = await loginAs("asha");
const D2 = await loginAs("ravi");

const duty = (who, isOnline) => who("PUT", "/my/duty", { isOnline });
const fleet = async () => (await boss("GET", "/fleet")).data;
const stopsOf = async (id) => (await fleet()).routes[id].stops.toSorted();
const reason = async (binId) => (await fleet()).waiting.find((item) => item.binId === binId)?.reason;
const reviews = async () => (await boss("GET", "/reviews")).data;
const report = (who, id, body) => who("POST", `/my/stops/${id}/problem`, body);
const settle = (number, decision) => boss("POST", `/problems/${number}`, { decision });
const FULL = ["B003", "B004", "B005", "B011", "B014"];
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(500, 7)]);
const ago = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();

// The drivers have been on duty with these stops for an hour, so an action from some minutes ago can be true.
const onDutySinceAnHour = () => db.prepare("UPDATE dutyPeriods SET startedAt = ?").run(ago(60));
const sinceAnHour = () => {
  onDutySinceAnHour();
  db.prepare("UPDATE assignments SET assignedAt = ?").run(ago(60));
};

beforeEach(async () => {
  await boss("POST", "/reset");
  await boss("POST", "/fleet/reset");
  db.exec("UPDATE drivers SET lat = 18.984, lng = 72.843"); // at the depot, less than 5 km from every full dustbin
});

// ---- Can't collect ----

test("a reported stop stays with the driver until the handler decides", async () => {
  await duty(D1, true);
  const { code, data } = await report(D1, "B005", { type: "blocked" });
  assert.equal(code, 201);
  assert.equal((await report(D1, "B005", { type: "damaged" })).data.code, "alreadyReported");
  assert.deepEqual(await stopsOf("D1"), FULL);
  const [problem] = (await reviews()).problems;
  assert.deepEqual([problem.number, problem.binId, problem.type, problem.driverName, problem.photoId], [data.number, "B005", "blocked", "Asha Patil", null]);
  assert.equal((await D1("GET", "/my/route")).data.problems.B005.type, "blocked");
});

test("keep: the driver tries again", async () => {
  await duty(D1, true);
  const { data } = await report(D1, "B005", { type: "blocked" });
  assert.equal((await settle(data.number, "keep")).code, 200);
  assert.deepEqual([(await reviews()).problems, await stopsOf("D1")], [[], FULL]);
  assert.equal((await settle(data.number, "keep")).data.code, "alreadyDecided");
  assert.equal((await report(D1, "B005", { type: "blocked" })).code, 201); // it can be reported again
});

test("release: another driver gets it", async () => {
  await duty(D1, true);
  await duty(D2, true);
  await settle((await report(D1, "B005", { type: "damaged" })).data.number, "release");
  assert.deepEqual(await stopsOf("D2"), ["B005"]);
});

test("hold: nobody gets it until the handler ends the hold", async () => {
  await duty(D1, true);
  await settle((await report(D1, "B005", { type: "damaged" })).data.number, "hold");
  assert.deepEqual([(await stopsOf("D1")).includes("B005"), await reason("B005")], [false, "onHold"]);
  assert.equal((await boss("PUT", "/fleet/stops/B005", { driverId: "D1" })).data.code, "onHold");
  await boss("POST", "/bins/B005/end-hold");
  assert.equal((await stopsOf("D1")).includes("B005"), true);
});

test("truck full: the other stops are shared out, and the driver gets nothing before unloading", async () => {
  await duty(D1, true);
  await settle((await report(D1, "B005", { type: "truckFull" })).data.number, "full");
  assert.deepEqual([await stopsOf("D1"), await reason("B003")], [[], "nextTrip"]);
  await D1("POST", "/my/unload", { latitude: 18.984, longitude: 72.843 });
  assert.deepEqual(await stopsOf("D1"), FULL);
});

test("breakdown: every stop goes to others and the driver is off duty", async () => {
  await duty(D1, true);
  await duty(D2, true);
  await settle((await report(D1, "B005", { type: "breakdown" })).data.number, "releaseAll");
  assert.deepEqual([await stopsOf("D1"), await stopsOf("D2")], [[], FULL]);
  assert.equal((await fleet()).drivers.find((driver) => driver.id === "D1").isOnline, false);
});

test("collecting it after all closes the report, and every decision is logged", async () => {
  await duty(D1, true);
  await report(D1, "B005", { type: "blocked" });
  await D1("POST", "/my/stops/B005/collect", {});
  assert.deepEqual((await reviews()).problems, []);
  assert.equal((await report(D1, "B005", { type: "blocked" })).data.code, "beingChecked");
  await settle((await report(D1, "B003", { type: "blocked" })).data.number, "release");
  const [entry] = (await reviews()).log;
  assert.deepEqual([entry.binId, entry.result, entry.reason, entry.actor], ["B003", "problem-release", "blocked", "boss"]);
});

test("only the right people and only known values", async () => {
  await duty(D1, true);
  assert.equal((await report(D2, "B005", { type: "blocked" })).data.code, "notYourStop");
  assert.equal((await report(D1, "B005", { type: "lazy" })).code, 400);
  const { data } = await report(D1, "B005", { type: "blocked" });
  assert.equal((await D1("POST", `/problems/${data.number}`, { decision: "keep" })).code, 403);
  assert.equal((await settle(data.number, "explode")).code, 400);
});

test("photos: real pictures up to 1 MB, seen by the handler only", async () => {
  await duty(D1, true);
  const photo = (bytes) => bytes.toString("base64");
  const bad = async (value) => (await report(D1, "B005", { type: "damaged", photo: value })).data.code;
  assert.equal(await bad(photo(Buffer.from("<svg onload=alert(1)>"))), "badPhoto");
  assert.equal(await bad(photo(Buffer.concat([JPEG, Buffer.alloc(1_100_000)]))), "badPhoto");
  assert.equal(await bad(42), "badPhoto");
  assert.equal((await report(D1, "B005", { type: "damaged", photo: photo(JPEG) })).code, 201);
  const [{ photoId }] = (await reviews()).problems;
  const see = (who) => fetch(`${base}/photos/${photoId}`, { headers: who && { Cookie: who.cookie } });
  assert.deepEqual([(await see()).status, (await see(D1)).status], [401, 403]);
  const answer = await see(boss);
  assert.deepEqual([answer.headers.get("content-type"), answer.headers.get("x-content-type-options")], ["image/jpeg", "nosniff"]);
  assert.deepEqual(Buffer.from(await answer.arrayBuffer()), JPEG);
});

// ---- Handover ----

const silent = (id, minutes) => db.prepare("UPDATE drivers SET heartbeatAt = ?, offDutyAt = CASE WHEN isOnline THEN offDutyAt ELSE ? END WHERE id = ?").run(ago(minutes), ago(minutes), id);

test("after 5 minutes off duty, High stops go to a driver on duty nearby, not earlier", async () => {
  await duty(D1, true);
  await duty(D2, true);
  await duty(D1, false);
  silent("D1", 4.9);
  tick();
  assert.deepEqual(await stopsOf("D1"), FULL);
  silent("D1", 5.1);
  tick();
  assert.deepEqual([await stopsOf("D1"), await stopsOf("D2")], [[], FULL]);
  const [entry] = (await reviews()).log;
  assert.deepEqual([entry.result, entry.driverName, entry.actor], ["handover", "Ravi Shinde", "system"]);
});

test("no heartbeat for 5 minutes counts too, and every call of the driver is a heartbeat", async () => {
  await duty(D1, true);
  await duty(D2, true);
  silent("D1", 6);
  await D1("GET", "/my/route");
  tick();
  assert.deepEqual(await stopsOf("D1"), FULL);
  silent("D1", 6);
  tick();
  assert.deepEqual(await stopsOf("D2"), FULL);
});

test("a silent driver gets no new stops until they are heard again", async () => {
  await duty(D1, true);
  silent("D1", 6);
  await boss("PATCH", "/bins/B001/fill", { fillPercentage: 90 });
  assert.equal(await reason("B001"), "silent");
  await D1("GET", "/my/route");
  assert.equal((await stopsOf("D1")).includes("B001"), true);
});

test("only High and only stops that are not being checked are moved", async () => {
  await duty(D1, true);
  await boss("PUT", "/bins/B001", { status: "Collection Required" }); // 25%: Low
  assert.equal((await stopsOf("D1")).includes("B001"), true);
  await D1("POST", "/my/stops/B005/collect", {}); // the handler must decide
  await D1("POST", "/my/stops/B003/collect", {});
  db.exec("UPDATE bins SET status = 'Partly collected' WHERE id = 'B003'");
  db.exec("UPDATE verifications SET state = 'partly' WHERE binId = 'B003'");
  await duty(D2, true);
  silent("D1", 6);
  tick();
  assert.deepEqual([await stopsOf("D1"), await stopsOf("D2")], [["B001", "B003", "B005"], ["B004", "B011", "B014"]]);
});

test("the capacity of the other truck counts, and the handler is told about the rest, once", async () => {
  await boss("PUT", "/fleet/trucks/T2", { capacityL: 500 });
  await duty(D1, true);
  await duty(D2, true);
  silent("D1", 6);
  tick();
  tick();
  assert.deepEqual([await stopsOf("D1"), await stopsOf("D2")], [["B004", "B011", "B014"], ["B003", "B005"]]);
  const { alerts } = await reviews();
  assert.deepEqual(alerts.map(({ kind, binId, driverName }) => [kind, binId, driverName]).toSorted(), ["B004", "B011", "B014"].map((id) => ["handoverFailed", id, "Asha Patil"]));
  await boss("POST", `/alerts/${alerts[0].number}/seen`);
  tick();
  assert.equal((await reviews()).alerts.length, 2);
});

test("a driver too far away, off duty or silent gets nothing", async () => {
  await duty(D1, true);
  await duty(D2, true);
  db.exec("UPDATE drivers SET lat = 19.3, lng = 72.9 WHERE id = 'D2'");
  silent("D1", 6);
  tick();
  assert.deepEqual(await stopsOf("D1"), FULL);
  db.exec("UPDATE drivers SET lat = 18.984, lng = 72.843 WHERE id = 'D2'");
  silent("D2", 6);
  tick();
  assert.deepEqual(await stopsOf("D1"), FULL);
  assert.equal((await reviews()).alerts.length, 5);
});

// ---- Poor network ----

test("the same action sent twice counts once", async () => {
  await duty(D1, true);
  sinceAnHour();
  const body = { actionId: randomUUID(), at: ago(10), confirmed: true };
  const [first, second] = [await D1("POST", "/my/stops/B005/collect", body), await D1("POST", "/my/stops/B005/collect", body)];
  assert.deepEqual([first.code, second.code, second.data], [200, 200, first.data]);
  assert.equal((await reviews()).verifications.length, 1);
  const problem = { actionId: randomUUID(), at: ago(10), type: "blocked" };
  await report(D1, "B003", problem);
  assert.equal((await report(D1, "B003", problem)).code, 201);
  assert.equal((await reviews()).problems.length, 1);
});

test("a late collection keeps its time, but is checked with readings from after it arrived", async () => {
  await duty(D1, true);
  sinceAnHour();
  const { latitude, longitude } = (await boss("GET", "/bins/B005")).data;
  await boss("POST", "/bins/B005/simulate-empty", { level: 5 });
  for (let i = 0; i < 3; i++) db.prepare("INSERT INTO readings (binId, level, source, at) VALUES ('B005', 5, 'simulated', ?)").run(ago(3 - i));
  const at = ago(20);
  await D1("POST", "/my/stops/B005/collect", { latitude, longitude, actionId: randomUUID(), at, confirmed: true });
  tick();
  const [check] = (await reviews()).verifications;
  assert.deepEqual([check.state, check.actionAt], ["waiting", at]);
  // The place was right then. It does not say where the driver is now.
  assert.equal((await fleet()).drivers.find((driver) => driver.id === "D1").gpsLive, false);
});

test("times from the future or long ago are not believed", async () => {
  await duty(D1, true);
  for (const [id, at] of [["B005", new Date(Date.now() + 3_600_000).toISOString()], ["B003", ago(60 * 24 * 3)], ["B004", "yesterday"]]) {
    await D1("POST", `/my/stops/${id}/collect`, { actionId: randomUUID(), at, confirmed: true });
    const check = (await reviews()).verifications.find((item) => item.binId === id);
    assert.ok(Math.abs(Date.now() - Date.parse(check.actionAt)) < 5000, id);
  }
});

test("a restart of the backend does not make drivers look silent", async () => {
  await duty(D1, true);
  silent("D1", 60);
  const { afterRestart } = await import("../services/handoverService.js");
  afterRestart();
  await duty(D2, true);
  tick();
  assert.deepEqual(await stopsOf("D1"), FULL);
});

test("a late collection of a stop that was given away: the handler is told", async () => {
  await duty(D1, true);
  onDutySinceAnHour();
  await duty(D2, true);
  await boss("PUT", "/fleet/stops/B005", { driverId: "D2" });
  const answer = await D1("POST", "/my/stops/B005/collect", { actionId: randomUUID(), at: ago(10), confirmed: true });
  assert.deepEqual([answer.code, answer.data.tooLate], [200, true]);
  assert.deepEqual(await stopsOf("D2"), ["B005"]);
  assert.deepEqual((await reviews()).alerts.map(({ kind, binId, driverName }) => [kind, binId, driverName]), [["lateCollect", "B005", "Asha Patil"]]);
});

test("a late collection from before the driver got this stop again does not count for it", async () => {
  await duty(D1, true);
  onDutySinceAnHour();
  await D1("POST", "/my/stops/B005/collect", {});
  await decide(boss, "B005");
  await boss("PATCH", "/bins/B005/fill", { fillPercentage: 92 }); // full again, and D1 gets it again
  assert.ok((await stopsOf("D1")).includes("B005"));
  const answer = await D1("POST", "/my/stops/B005/collect", { actionId: randomUUID(), at: ago(10), confirmed: true });
  assert.equal(answer.data.tooLate, true);
  assert.equal((await boss("GET", "/bins/B005")).data.status, "Collection Required");
  assert.equal((await reviews()).alerts.length, 1);
});

test("a late collection while the next driver's stop is being checked: the handler is told", async () => {
  await duty(D1, true);
  onDutySinceAnHour();
  await duty(D2, true);
  await boss("PUT", "/fleet/stops/B005", { driverId: "D2" });
  await D2("POST", "/my/stops/B005/collect", {});
  await D1("POST", "/my/stops/B005/collect", { actionId: randomUUID(), at: ago(10), confirmed: true });
  assert.deepEqual((await reviews()).alerts.map(({ kind, binId, driverName }) => [kind, binId, driverName]), [["lateCollect", "B005", "Asha Patil"]]);
});

// ---- What the handler decided stays, also below 76% ----

test("a dustbin that the handler wants collected still waits after the next sensor update", async () => {
  await boss("PATCH", "/bins/B001/status", { status: "Collection Required" }); // 25% full
  await boss("POST", "/simulate");
  assert.equal((await boss("GET", "/bins/B001")).data.status, "Collection Required");
  await duty(D1, true);
  assert.ok((await stopsOf("D1")).includes("B001"));
});

test("a hold stays after the next sensor update", async () => {
  await boss("PATCH", "/bins/B001/status", { status: "Collection Required" });
  await duty(D1, true);
  await settle((await report(D1, "B001", { type: "damaged" })).data.number, "hold");
  await boss("POST", "/simulate");
  await boss("PATCH", "/bins/B001/fill", { fillPercentage: 90 });
  assert.equal(await reason("B001"), "onHold");
  assert.ok(!(await stopsOf("D1")).includes("B001"));
});

test("a dustbin that nobody asked for goes back to Pending below 76%", async () => {
  await boss("PATCH", "/bins/B004/fill", { fillPercentage: 60 });
  assert.equal((await boss("GET", "/bins/B004")).data.status, "Pending");
});

// ---- Overdue ----

test("High for too long: overdue, and given out first", async (context) => {
  await boss("PUT", "/bins/B004", { sizeL: 240 });
  db.prepare("UPDATE bins SET highSince = ? WHERE id = 'B004'").run(ago(119));
  assert.equal((await boss("GET", "/bins/B004")).data.isOverdue, false);
  db.prepare("UPDATE bins SET highSince = ? WHERE id = 'B004'").run(ago(121));
  assert.equal((await boss("GET", "/bins/B004")).data.isOverdue, true);
  await boss("PUT", "/fleet/drivers/D1", { maxStops: 1 });
  await duty(D1, true);
  assert.deepEqual(await stopsOf("D1"), ["B004"]); // the emptiest of the five
  assert.equal((await D1("GET", "/my/route")).data.stops[0].isOverdue, true);
  await boss("PUT", "/settings", { overdueMinutes: 200 });
  context.after(() => boss("PUT", "/settings", { overdueMinutes: 120 }));
  assert.equal((await boss("GET", "/bins/B004")).data.isOverdue, false);
});

test("the time starts when it becomes High and ends when it is emptied", async () => {
  await boss("PATCH", "/bins/B001/fill", { fillPercentage: 80 });
  const since = db.prepare("SELECT highSince FROM bins WHERE id = 'B001'").get().highSince;
  assert.ok(Date.now() - Date.parse(since) < 5000);
  await boss("PATCH", "/bins/B001/fill", { fillPercentage: 90 });
  assert.equal(db.prepare("SELECT highSince FROM bins WHERE id = 'B001'").get().highSince, since);
  await boss("PATCH", "/bins/B001/fill", { fillPercentage: 10 });
  assert.equal(db.prepare("SELECT highSince FROM bins WHERE id = 'B001'").get().highSince, null);
});
