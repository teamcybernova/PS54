// Strange readings: sudden jumps, full only after some time, sensors that need cleaning, dustbins that fill
// too fast, and reports and photos that are compared with the reading. The clock is simulated.
import { test, after, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";
import { citizenReport, db, decide, loginAs, send, stop, PASSWORD } from "./helpers.js";
const { runSensorUpdate } = await import("../services/sensorService.js");
const { tick } = await import("../services/watchService.js");

after(stop);
const boss = await loginAs("boss", "handler");
await boss("PUT", "/fleet/drivers/D1", { username: "asha", password: PASSWORD });
const D1 = await loginAs("asha");
const PHOTO = "iVBORw0KGgo="; // the first bytes of a PNG
const MINUTE = 60_000;
let key;

// B001 has a real sensor: 120 cm is empty, 20 cm is full, so 1 cm is 1%.
const measure = async (level) => {
  mock.timers.tick(20_000);
  return (await send("POST", "/ingest/readings", { body: { distanceCm: 120 - level }, headers: { "X-Device-Key": key } })).data;
};
const series = async (...levels) => { for (const level of levels) await measure(level); };
const bin = async (id = "B001") => (await boss("GET", `/bins/${id}`)).data;
const reviews = async () => (await boss("GET", "/reviews")).data;
const flags = async (id = "B001") => (await reviews()).flags.filter((flag) => flag.binId === id);
const kinds = async (id) => (await flags(id)).map((flag) => flag.kind);
const settle = async (decision, id) => boss("POST", `/sensor-flags/${(await flags(id))[0].number}`, { decision });
const limits = (values) => boss("PUT", "/settings", values);
const ownerOf = (id = "B001") => db.prepare("SELECT driverId FROM assignments WHERE binId = ?").get(id)?.driverId ?? null;
const log = async () => (await reviews()).log.filter((row) => row.binId === "B001").map((row) => row.result);
// The driver's app goes on calling, so nobody counts as "Connection lost".
const later = async (minutes) => { mock.timers.tick(minutes * MINUTE); await D1("GET", "/my/route"); tick(); };
const onDuty = async () => { await D1("PUT", "/my/duty", { isOnline: true }); await D1("GET", "/my/route"); };

beforeEach(async (context) => {
  mock.timers.enable({ apis: ["Date"], now: Date.now() });
  context.after(() => mock.timers.reset());
  await boss("DELETE", "/bins/B001/sensor");
  await boss("POST", "/reset");
  db.exec("DELETE FROM settings WHERE name <> 'topUpKm'; DELETE FROM readings");
  key = (await boss("PUT", "/bins/B001/sensor", { emptyCm: 120, fullCm: 20 })).data.key;
});

// ---- 1. Sudden jump ----

test("20% to 100% in one step is Suspect: the old level stays and no driver is sent", async () => {
  await onDuty();
  await series(20);
  assert.deepEqual(await measure(100), { accepted: false, reason: "jump", level: 100 });
  const [flag] = await flags();
  assert.deepEqual([flag.kind, flag.holds, flag.levelBefore, flag.level], ["jump", true, 20, 100]);
  assert.deepEqual([(await bin()).fillPercentage, (await bin()).flags.length], [20, 1]);
  await later(30);
  assert.equal(ownerOf(), null);
});

test("a rise of exactly the limit is normal, and the limit can be changed", async () => {
  await series(20, 45);
  assert.deepEqual(await kinds(), []);
  await limits({ suspectJump: 10 });
  assert.equal((await measure(60)).accepted, false);
  await limits({ suspectJump: 60 });
  assert.equal((await measure(100)).accepted, true);
});

test("more readings that agree confirm it, and then a driver is sent", async () => {
  await onDuty();
  await series(20, 100, 98);
  assert.deepEqual(await kinds(), ["jump"]);
  assert.equal((await measure(99)).accepted, true); // the second one that agrees
  assert.deepEqual([await kinds(), (await bin()).fillPercentage], [[], 99]);
  await later(2);
  assert.equal(ownerOf(), "D1");
  assert.deepEqual((await log()).slice(0, 2), ["flag-confirmed", "flag-jump"]);
});

test("the number of readings can be changed, and readings that differ start again", async () => {
  await limits({ suspectReadings: 3 });
  await series(20, 100, 60, 100, 100, 100);
  assert.deepEqual(await kinds(), ["jump"]);
  assert.equal((await measure(100)).accepted, true);
});

test("back to the usual level: it was nothing", async () => {
  await series(20, 100);
  assert.equal((await measure(21)).accepted, true);
  assert.deepEqual([await kinds(), (await bin()).fillPercentage, (await log())[0]], [[], 21, "flag-normal"]);
});

test("the handler confirms a jump: a driver gets it at once", async () => {
  await onDuty();
  await series(20, 100);
  assert.equal((await settle("right")).code, 200);
  assert.deepEqual([(await bin()).fillPercentage, (await bin()).status, ownerOf()], [100, "Collection Required", "D1"]);
  assert.deepEqual(await kinds(), []);
});

test("the handler says it is wrong: the sensor must be cleaned and is not believed until then", async () => {
  await onDuty();
  await series(20, 100);
  const { number } = (await flags())[0];
  await settle("wrong");
  assert.equal((await boss("POST", `/sensor-flags/${number}`, { decision: "right" })).data.code, "alreadyDecided");
  await series(100, 100, 100, 100);
  await later(10);
  assert.deepEqual([await kinds(), (await bin()).fillPercentage, ownerOf()], [["cleaning"], 20, null]);
  await settle("cleaned");
  await measure(22);
  assert.deepEqual([await kinds(), (await bin()).fillPercentage], [[], 22]);
});

test("a simulated dustbin jumps too, and a Medium one on the way is not taken while it is Suspect", async () => {
  await boss("PATCH", "/bins/B008/fill", { fillPercentage: 45 });
  await boss("POST", "/bins/B008/simulate-empty", { level: 100 });
  assert.deepEqual([await kinds("B008"), (await bin("B008")).fillPercentage], [["jump"], 45]);
  await limits({ topUpKm: 5 });
  await onDuty();
  assert.equal(ownerOf("B008"), null);
  await limits({ topUpKm: 0 });
  runSensorUpdate(); // the next simulated reading is a normal one
  assert.deepEqual(await kinds("B008"), []);
});

test("a simulated reading with exactly the same level as before clears a Suspect one too", async (context) => {
  await boss("PATCH", "/bins/B008/fill", { fillPercentage: 45 });
  await boss("POST", "/bins/B008/simulate-empty", { level: 100 });
  assert.deepEqual(await kinds("B008"), ["jump"]);
  context.mock.method(Math, "random", () => 0); // 0% higher
  runSensorUpdate();
  assert.deepEqual([await kinds("B008"), (await bin("B008")).fillPercentage], [[], 45]);
});

test("a level or a status from the handler answers the question, and a Suspect dustbin cannot be assigned", async () => {
  await onDuty();
  await boss("POST", "/bins/B008/simulate-empty", { level: 100 });
  await boss("PATCH", "/bins/B008/status", { status: "Collection Required" });
  assert.deepEqual([await kinds("B008"), ownerOf("B008")], [[], "D1"]);
});

// ---- 2. Full only after some time ----

test("high for a short time is not full", async () => {
  await onDuty();
  await series(60, 80);
  assert.deepEqual([(await bin()).status, (await bin()).priority], ["Pending", "High"]);
  await later(1);
  assert.equal(ownerOf(), null);
  await measure(70); // something was in front of it
  await later(5);
  assert.equal((await bin()).status, "Pending");
  await measure(80);
  await later(1);
  assert.equal((await bin()).status, "Pending"); // the time starts again
  await later(1);
  assert.deepEqual([(await bin()).status, ownerOf()], ["Collection Required", "D1"]);
});

test("the time can be changed: 0 is at once, and simulated dustbins follow the same rule", async () => {
  await limits({ fullMinutes: 0 });
  await series(60, 80);
  assert.equal((await bin()).status, "Collection Required");
  await limits({ fullMinutes: 10 });
  await boss("PATCH", "/bins/B008/fill", { fillPercentage: 70 });
  await boss("POST", "/bins/B008/simulate-empty", { level: 90 });
  await later(9);
  assert.equal((await bin("B008")).status, "Pending");
  await later(1);
  assert.equal((await bin("B008")).status, "Collection Required");
  await boss("PATCH", "/bins/B009/fill", { fillPercentage: 90 }); // typed by the handler: no doubt
  assert.equal((await bin("B009")).status, "Collection Required");
});

test("no SMS about overflow while the level is Suspect or too new", async () => {
  await limits({ handlerPhones: "+919800000008", suspectJump: 100 });
  const texts = () => db.prepare("SELECT text FROM smsMessages WHERE text LIKE '%B001%'").all().length;
  await series(80, 97);
  tick();
  assert.equal(texts(), 0);
  await later(2);
  assert.equal(texts(), 1);
});

// ---- 3. Still full after a collection ----

// The driver marks B001 as collected without GPS, so the handler decides.
async function collectFull() {
  await onDuty();
  await series(60, 80, 90);
  await later(2);
  assert.equal(ownerOf(), "D1");
  await D1("POST", "/my/stops/B001/collect", {});
}

test("full after an approved collection: clean the sensor, and no driver is sent again", async () => {
  await collectFull();
  await decide(boss, "B001");
  await measure(90);
  const [flag] = await flags();
  assert.deepEqual([flag.kind, flag.cause, flag.holds], ["cleaning", "fullAfter", true]);
  await measure(91);
  await later(10);
  assert.equal(ownerOf(), null);
  await series(5, 5); // cleaned
  assert.deepEqual([await kinds(), (await bin()).fillPercentage], [[], 5]);
});

test("full again in one step after a verified collection: the same", async () => {
  await onDuty();
  await series(60, 80, 90);
  await later(2);
  const { latitude, longitude } = await bin();
  await D1("POST", "/my/stops/B001/collect", { latitude, longitude });
  await series(5, 5, 5, 5);
  assert.equal((await bin()).status, "Collected");
  await series(95, 95, 95);
  assert.deepEqual([await kinds(), (await bin()).fillPercentage], [["cleaning"], 5]);
  await D1("GET", "/my/route"); // still connected
  await settle("right"); // it is really full again
  assert.deepEqual([(await bin()).fillPercentage, ownerOf()], [95, "D1"]);
  await measure(95);
  assert.deepEqual(await kinds(), []); // and the handler is not asked again
});

test("not after the time, and not when it fills up step by step", async () => {
  await limits({ cleanMinutes: 5 });
  await collectFull();
  await decide(boss, "B001");
  mock.timers.tick(6 * MINUTE);
  await measure(90);
  assert.deepEqual(await kinds(), []);
  await limits({ cleanMinutes: 60 });
  await series(5, 5, 30, 55, 80); // emptied, and then it really fills up
  assert.deepEqual(await kinds(), []);
});

test("cleaned but still full: asked again", async () => {
  await collectFull();
  await decide(boss, "B001");
  await measure(90);
  await settle("cleaned");
  await later(1);
  assert.equal(ownerOf(), null); // the old level sends nobody
  await measure(90);
  assert.deepEqual(await kinds(), ["cleaning"]);
});

// ---- 4. Much faster than usual ----

// A day at 2 points per hour, then readings every 5 minutes.
async function usualDay() {
  const add = db.prepare("INSERT INTO readings (binId, level, source, at) VALUES ('B001', ?, 'sensor', ?)");
  db.prepare("UPDATE devices SET createdAt = ? WHERE binId = 'B001'").run(new Date(Date.now() - 2 * 86_400_000).toISOString());
  for (let i = 0; i <= 20; i++) add.run(i, new Date(Date.now() - (21 - i) * 30 * MINUTE).toISOString());
  db.exec("UPDATE bins SET fillPercentage = 20, priority = 'Low' WHERE id = 'B001'");
}
const every5 = async (...levels) => { for (const level of levels) { mock.timers.tick(5 * MINUTE - 20_000); await measure(level); } };

test("much faster than its usual rate: the handler is asked once, and drivers are still sent", async () => {
  await usualDay();
  await onDuty();
  await every5(20, 21, 21); // as always
  assert.deepEqual(await kinds(), []);
  await every5(32, 44, 56);
  const [flag] = await flags();
  assert.deepEqual([flag.kind, flag.holds, flag.times > 3], ["fast", false, true]);
  await settle("right");
  await every5(68, 80, 81);
  assert.deepEqual(await kinds(), []);
  await later(2);
  assert.equal(ownerOf(), "D1");
});

test("the factor and the smallest rise can be changed", async () => {
  await usualDay();
  await limits({ fastMinRise: 60 });
  await every5(20, 32, 44, 56);
  assert.deepEqual(await kinds(), []);
  await limits({ fastMinRise: 30, fastFactor: 50 });
  await every5(58);
  assert.deepEqual(await kinds(), []);
  await limits({ fastFactor: 3 });
  await every5(60);
  assert.deepEqual(await kinds(), ["fast"]);
});

test("simulated dustbins: hours of normal updates, also with another interval, are never too fast", async () => {
  for (const minutes of [60, 1, 3]) {
    for (let i = 0; i < 40; i++) { mock.timers.tick(minutes * MINUTE); runSensorUpdate(); tick(); }
  }
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sensorFlags WHERE kind <> 'cleaning'").get().n, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sensorFlags").get().n, 0);
});

// ---- 5. Reports and photos ----

let person = 0; // each report comes from another address, because one person may send only a few
const report = (id, kind = "overflow") => citizenReport(`10.0.1.${++person}`, id, { kind, photo: PHOTO });
const answer = async (isRight, list = "reports", path = "citizen-reports") => boss("POST", `/${path}/${(await reviews())[list][0].number}/reading`, { isRight });

test("a citizen's report keeps the reading of that moment, and confirms a Suspect one", async () => {
  await onDuty();
  await series(20, 100);
  await report("B001");
  const item = (await reviews()).reports[0];
  assert.deepEqual([item.readingLevel, item.readingAnswer, item.photoId > 0, Boolean(item.readingAt)], [100, null, true, true]);
  assert.deepEqual((await flags())[0].evidence.map((found) => [found.reason, found.photoId]), [["citizen-overflow", item.photoId]]);
  assert.equal((await answer(true)).code, 200);
  assert.deepEqual([await kinds(), (await bin()).fillPercentage, ownerOf()], [[], 100, "D1"]);
  assert.equal((await answer(false)).data.code, "alreadyDecided");
});

test("an overflow that the sensor does not see: the sensor is checked, and the driver can still be sent", async () => {
  await onDuty();
  await series(20);
  await report("B001");
  await answer(false);
  const [flag] = await flags();
  assert.deepEqual([flag.kind, flag.cause, flag.holds], ["cleaning", "saidWrong", false]);
  await boss("POST", `/citizen-reports/${(await reviews()).reports[0].number}`, { decision: "collect" });
  assert.equal(ownerOf(), "D1");
});

test("a driver's photo shows that the reading is wrong: the stop leaves the route and waits", async () => {
  await onDuty();
  await series(60, 80, 90);
  await later(2);
  assert.equal(ownerOf(), "D1");
  await D1("POST", "/my/stops/B001/problem", { type: "damaged", photo: PHOTO });
  const [problem] = (await reviews()).problems;
  assert.deepEqual([problem.readingLevel, problem.photoId > 0], [90, true]);
  assert.equal((await answer(false, "problems", "problems")).code, 200);
  assert.deepEqual([await kinds(), ownerOf()], [["cleaning"], null]);
  await later(10);
  assert.equal(ownerOf(), null);
  const { waiting } = (await boss("GET", "/fleet")).data;
  assert.equal(waiting.find((item) => item.binId === "B001").reason, "suspect");
  assert.equal((await boss("PUT", "/fleet/stops/B001", { driverId: "D1" })).data.code, "notSent");
  await settle("right");
  assert.equal(ownerOf(), "D1");
});

test("a new report with a new reading is answered again", async () => {
  await series(20);
  await report("B001");
  await answer(true);
  await report("B001");
  assert.equal((await reviews()).reports[0].readingAnswer, "right"); // the same reading
  await measure(24);
  await report("B001");
  assert.deepEqual([(await reviews()).reports[0].readingAnswer, (await reviews()).reports[0].readingLevel], [null, 24]);
});

// ---- Rights and limits ----

test("only the handler decides, and only with sensible answers", async () => {
  await series(20, 100);
  await report("B001");
  const [{ number }] = await flags();
  const [{ number: reportNumber }] = (await reviews()).reports;
  assert.equal((await D1("POST", `/sensor-flags/${number}`, { decision: "right" })).code, 403);
  assert.equal((await D1("POST", `/citizen-reports/${reportNumber}/reading`, { isRight: true })).code, 403);
  for (const decision of ["cleaned", "yes", undefined, "__proto__"]) assert.equal((await boss("POST", `/sensor-flags/${number}`, { decision })).code, 400, String(decision));
  for (const isRight of ["true", 1, null]) assert.equal((await boss("POST", `/citizen-reports/${reportNumber}/reading`, { isRight })).code, 400);
  assert.equal((await boss("POST", "/sensor-flags/999", { decision: "right" })).code, 409);
});

test("the limits are checked and saved", async () => {
  const names = ["suspectJump", "suspectReadings", "fullMinutes", "cleanMinutes", "fastFactor", "fastMinutes", "fastMinRise"];
  const { data } = await boss("GET", "/settings");
  assert.deepEqual(names.map((name) => data.limits[name]), [25, 2, 2, 30, 3, 30, 30]);
  for (const name of names) {
    for (const bad of [-1, 99999, "5", null]) assert.equal((await limits({ [name]: bad })).data.code, "badSetting", `${name} ${bad}`);
    assert.equal((await limits({ [name]: data.ranges[name].max })).data.limits[name], data.ranges[name].max);
  }
});
