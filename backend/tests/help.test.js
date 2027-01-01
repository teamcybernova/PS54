// "I can't continue": the driver goes off duty and the handler is told at once.
import { test, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { db, loginAs, stop, PASSWORD } from "./helpers.js";
import { tick } from "../services/watchService.js";

after(stop);
const boss = await loginAs("boss", "handler");
const drivers = {};
for (const id of ["D1", "D2"]) {
  await boss("PUT", `/fleet/drivers/${id}`, { username: `driver-${id}`, password: PASSWORD, phone: `+9198000000${id[1]}0` });
  drivers[id] = await loginAs(`driver-${id}`);
}
const { D1, D2 } = drivers;
const duty = (who, isOnline) => who("PUT", "/my/duty", { isOnline, ...(!isOnline && { type: "shiftEnded" }) });
const fleet = async () => (await boss("GET", "/fleet")).data;
const driver = async (id) => (await fleet()).drivers.find((item) => item.id === id);
const alerts = async () => (await boss("GET", "/reviews")).data.alerts.filter((alert) => alert.kind === "driverAway");
const urgent = async () => (await boss("GET", "/alerts/urgent")).data.numbers;
const say = (who, body) => who("POST", "/my/cant-continue", body);
const ago = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();

beforeEach(async () => {
  await boss("POST", "/reset");
  await boss("PUT", "/settings", { handlerPhones: "" });
  db.exec("DELETE FROM smsMessages; DELETE FROM syncedActions; UPDATE drivers SET lat = 18.984, lng = 72.843");
});

test("the driver goes off duty, keeps the stops, and the handler is told", async () => {
  await duty(D1, true);
  assert.deepEqual(await urgent(), []);
  assert.equal((await say(D1, { type: "accident" })).code, 201);
  const [alert, ...others] = await alerts();
  assert.deepEqual([alert.driverId, alert.driverName, alert.pending, alert.details, others], ["D1", "Asha Patil", 5, { cause: "cantContinue", type: "accident" }, []]);
  assert.deepEqual(await urgent(), [alert.number]);
  assert.deepEqual([(await driver("D1")).isOnline, (await fleet()).routes.D1.stops.length], [false, 5]);
  const row = (await boss("GET", "/reviews")).data.log.find((item) => item.result === "cantContinue");
  assert.deepEqual([row.driverName, row.reason, row.actor], ["Asha Patil", "accident", "driver-D1"]);
});

test("only these reasons, and only drivers", async () => {
  await duty(D1, true);
  for (const type of ["breakdown", "accident", "health", "fuel", "shiftEnded", "other"]) assert.equal((await say(D1, { type, note: "Lost the key" })).code, 201, type);
  assert.deepEqual((await alerts()).map((alert) => alert.details), [{ cause: "cantContinue", type: "other", note: "Lost the key" }]); // one alert, with the newest reason
  for (const type of [undefined, "tired", ""]) assert.equal((await say(D1, { type })).code, 400);
  assert.equal((await say(boss, { type: "health" })).code, 403);
  assert.equal((await D1("GET", "/alerts/urgent")).code, 403);
});

test("the alert goes away after an assignment, and when the driver goes on duty again", async () => {
  await duty(D1, true);
  await duty(D2, true);
  await say(D1, { type: "breakdown" });
  const { moves } = (await boss("POST", "/fleet/drivers/D1/handover/plan", { driverIds: ["D2"] })).data;
  await boss("POST", "/fleet/drivers/D1/handover", { reason: "Broke down", driverIds: ["D2"], plan: Object.fromEntries(moves.map((move) => [move.binId, move.driverId])) });
  assert.deepEqual([await alerts(), await urgent()], [[], []]);

  await say(D2, { type: "health" });
  assert.equal((await alerts()).length, 1);
  await duty(D2, true);
  assert.equal((await alerts()).length, 0);
});

test("without dustbins the handler is told too, and closes the alert", async () => {
  await duty(D1, true);
  await duty(D2, true);
  await say(D2, { type: "accident" });
  tick();
  const [alert] = await alerts();
  assert.deepEqual([alert.driverId, alert.pending], ["D2", 0]);
  assert.equal((await boss("POST", `/alerts/${alert.number}/seen`)).code, 200);
  tick();
  assert.deepEqual(await alerts(), []);
});

test("nobody reacts: the stops stay with the driver for 5 minutes, and so does the alert", async (context) => {
  await duty(D1, true);
  await duty(D2, true);
  await say(D1, { type: "health" });
  context.mock.timers.enable({ apis: ["Date"], now: Date.now() + 4 * 60_000 });
  await D2("GET", "/my/route");
  tick();
  assert.deepEqual([(await fleet()).routes.D1.stops.length, (await alerts()).length], [5, 1]);
});

test("sent twice it counts once, and a late one is ignored when the driver works again", async () => {
  await duty(D1, true);
  const action = { type: "health", actionId: randomUUID(), at: new Date().toISOString() };
  await say(D1, action);
  await duty(D1, true);
  await say(D1, action);
  assert.deepEqual([(await alerts()).length, (await driver("D1")).isOnline], [0, true]);

  const late = await say(D1, { type: "health", actionId: randomUUID(), at: ago(30) });
  assert.deepEqual([late.data.tooLate, (await alerts()).length, (await driver("D1")).isOnline], [true, 0, true]);
  db.exec("DELETE FROM dutyPeriods WHERE endedAt IS NOT NULL");
  db.prepare("UPDATE dutyPeriods SET startedAt = ? WHERE driverId = 'D1' AND endedAt IS NULL").run(ago(60));
  await say(D1, { type: "health", actionId: randomUUID(), at: ago(30) });
  assert.deepEqual([(await alerts()).length, (await driver("D1")).isOnline], [1, false]);
});

test("the handlers get an SMS with the phone number of the driver", async () => {
  await boss("PUT", "/settings", { handlerPhones: "+919800000099" });
  await duty(D1, true);
  db.exec("DELETE FROM smsMessages");
  await say(D1, { type: "breakdown" });
  const messages = db.prepare("SELECT phone, text FROM smsMessages").all();
  assert.equal(messages.length, 1);
  assert.equal(messages[0].phone, "+919800000099");
  assert.match(messages[0].text, /Asha Patil is offline with 5 bins pending.*breakdown.*\+919800000010/);
});
