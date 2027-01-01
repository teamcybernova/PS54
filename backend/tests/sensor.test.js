// The real sensor (ESP32): its key, distances, outliers, offline status, and that the simulator never touches it.
import { test, after, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";
import { db, loginAs, send, stop } from "./helpers.js";
const { runSensorUpdate } = await import("../services/sensorService.js");
const { confirmFull } = await import("../services/sensorCheckService.js");

after(stop);
const boss = await loginAs("boss", "handler");
let key;

const post = (distanceCm, deviceKey = key) => send("POST", "/ingest/readings", { body: { distanceCm }, headers: { "X-Device-Key": deviceKey } });
// A device may not send twice within a few seconds, so the clock moves on before each reading.
const measure = async (distanceCm) => { mock.timers.tick(20_000); return (await post(distanceCm)).data; };
const bin = async (id = "B001") => (await boss("GET", `/bins/${id}`)).data;
const history = async (id = "B001") => (await boss("GET", `/bins/${id}/readings`)).data;

beforeEach(async (context) => {
  mock.timers.enable({ apis: ["Date"], now: Date.now() });
  context.after(() => mock.timers.reset());
  await boss("DELETE", "/bins/B001/sensor");
  await boss("POST", "/reset");
  // Empty: 120 cm down to the floor. Full: 20 cm. So 1 cm is 1%.
  key = (await boss("PUT", "/bins/B001/sensor", { emptyCm: 120, fullCm: 20 })).data.key;
});

test("the distances give the fill level", async () => {
  assert.equal((await measure(80)).level, 40);
  assert.equal((await bin()).fillPercentage, 40);
  assert.equal((await bin()).priority, "Low");
  assert.equal((await measure(65)).level, 55);
  assert.equal((await bin()).priority, "Medium");
  await measure(45); await measure(30); // a higher level in steps
  assert.equal((await bin()).status, "Pending"); // not high for long enough yet
  mock.timers.tick(2 * 60_000);
  confirmFull();
  assert.equal((await bin()).status, "Collection Required");
  await measure(15); // closer than "full" is still 100%
  assert.equal((await bin()).fillPercentage, 100);
});

test("only the device's own key works, and it is saved only as a hash", async () => {
  mock.timers.tick(20_000);
  assert.equal((await post(80, "wrong")).code, 401);
  assert.equal((await send("POST", "/ingest/readings", { body: { distanceCm: 80 } })).code, 401);
  assert.equal((await send("POST", "/ingest/readings", { body: { distanceCm: 80 }, cookie: boss.cookie })).code, 401);
  assert.equal((await bin()).fillPercentage, 25);
  assert.ok(!JSON.stringify(db.prepare("SELECT * FROM devices").all()).includes(key));
  assert.ok(!JSON.stringify([await bin(), await history()]).includes(key));

  const again = (await boss("POST", "/bins/B001/sensor/key")).data.key;
  assert.equal((await post(80)).code, 401); // the old key stops at once
  assert.equal((await post(80, again)).code, 200);
  assert.equal((await post(80, again)).code, 429); // too fast
});

test("wrong keys are stopped after many tries", async () => {
  const codes = [];
  for (let i = 0; i < 40; i++) codes.push((await send("POST", "/ingest/readings", { body: { distanceCm: 80 }, headers: { "X-Device-Key": "guess" + i, "X-Forwarded-For": "10.0.0.9" } })).code);
  assert.deepEqual([codes[0], codes.at(-1)], [401, 429]);
});

test("impossible distances are ignored but kept in the history", async () => {
  await measure(80);
  for (const bad of [0, 1, 900, 200]) assert.equal((await measure(bad)).accepted, false, String(bad));
  assert.equal((await measure(null)).reason, "noEcho");
  assert.equal((await bin()).fillPercentage, 40);
  const rows = await history();
  assert.deepEqual(rows.filter((row) => row.source === "sensor").map((row) => row.accepted), [false, false, false, false, false, true]);
  mock.timers.tick(20_000);
  for (const bad of ["80", {}, true]) assert.equal((await post(bad)).code, 400, String(bad));
});

test("one strange reading is ignored, but a change that is seen twice is accepted", async () => {
  await measure(40); // 80%
  assert.equal((await measure(115)).reason, "jump"); // 5%: a hand or a bag in front of the sensor?
  assert.equal((await bin()).fillPercentage, 80);
  assert.equal((await measure(39)).accepted, true); // back to normal
  assert.equal((await measure(115)).accepted, false); // the spike before does not count
  assert.equal((await measure(114)).accepted, true); // really emptied
  assert.equal((await bin()).fillPercentage, 6);
  const levels = (await history()).filter((row) => row.accepted && row.source === "sensor").map((row) => row.level);
  assert.deepEqual(levels, [6, 5, 81, 80]); // newest first; the confirmed one counts too
});

test("the simulator, the demo buttons and a reset never change the real bin", async () => {
  await measure(30); // 90%: the simulated truck would like to empty it
  const before = await bin();
  for (let i = 0; i < 12; i++) runSensorUpdate();
  await boss("POST", "/simulate");
  assert.equal((await boss("PATCH", "/bins/B001/fill", { fillPercentage: 5 })).data.code, "realSensor");
  assert.equal((await boss("PUT", "/bins/B001", { fillPercentage: 5 })).data.code, "realSensor");
  assert.deepEqual(await bin(), before);
  await boss("POST", "/reset");
  assert.deepEqual([(await bin()).fillPercentage, (await bin()).sensor.type], [90, "real"]);
  mock.timers.tick(20_000);
  assert.equal((await post(29)).code, 200); // the key still works, so the ESP32 needs no new program
  assert.ok((await history()).every((row) => row.source !== "simulated"));
});

test("the simulated bins have a history too", async () => {
  runSensorUpdate();
  runSensorUpdate();
  const rows = await history("B008");
  assert.equal(rows.filter((row) => row.source === "simulated").length, 2);
  assert.equal(rows[0].level, (await bin("B008")).fillPercentage);
  assert.ok(rows[0].at >= rows[1].at);
});

test("offline, faulty and waiting sensors are shown", async () => {
  const state = async () => (await bin()).sensor.state;
  assert.equal(await state(), "waiting");
  await measure(80);
  assert.equal(await state(), "online");
  mock.timers.tick(4 * 60_000);
  assert.equal(await state(), "offline");
  await measure(null); // it talks, but measures nothing
  assert.equal(await state(), "faulty");
  await measure(80);
  assert.equal(await state(), "online");
  assert.equal((await bin("B002")).sensor.type, "simulated");
});

test("the handler sets the distances, and only sensible ones", async () => {
  for (const bad of [{ emptyCm: 20, fullCm: 120 }, { emptyCm: 25, fullCm: 20 }, { emptyCm: 900, fullCm: 20 }, { emptyCm: 100, fullCm: 1 }, { emptyCm: "100", fullCm: 20 }, {}]) {
    assert.equal((await boss("PUT", "/bins/B001/sensor", bad)).data.code, "badDistances", JSON.stringify(bad));
  }
  const { data } = await boss("PUT", "/bins/B001/sensor", { emptyCm: 100, fullCm: 20 });
  assert.equal(data.key, undefined); // changing the distances keeps the key
  assert.equal((await measure(60)).level, 50);
});

test("without its device a bin is simulated again", async () => {
  await boss("DELETE", "/bins/B001/sensor");
  mock.timers.tick(20_000);
  assert.equal((await post(80)).code, 401);
  assert.equal((await bin()).sensor.type, "simulated");
  assert.equal((await boss("DELETE", "/bins/B001/sensor")).code, 404);
});
