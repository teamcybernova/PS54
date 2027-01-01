// A driver with uncollected dustbins who is off duty, cannot continue or is not heard from: the handler
// gets one alert. No dustbin moves before the handler assigns it or the 5 minutes are over (auto.test.js).
import { test, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { db, decide, loginAs, stop, PASSWORD } from "./helpers.js";
import { tick } from "../services/watchService.js";
import { afterRestart } from "../services/awayService.js";

after(stop);
const boss = await loginAs("boss", "handler");
const drivers = {};
for (const id of ["D1", "D2", "D3"]) {
  await boss("PUT", `/fleet/drivers/${id}`, { username: `driver-${id}`, password: PASSWORD, phone: `+9198000000${id[1]}0` });
  drivers[id] = await loginAs(`driver-${id}`);
}
const { D1, D2, D3 } = drivers;
const FULL = ["B003", "B004", "B005", "B011", "B014"];
const duty = (who, isOnline) => who("PUT", "/my/duty", { isOnline, ...(!isOnline && { type: "shiftEnded" }) });
const fleet = async () => (await boss("GET", "/fleet")).data;
const stopsOf = async (id) => (await fleet()).routes[id].stops.toSorted();
const reviews = async () => (await boss("GET", "/reviews")).data;
const alerts = async () => (await reviews()).alerts.filter((alert) => alert.kind === "driverAway");
const urgent = async () => (await boss("GET", "/alerts/urgent")).data.numbers;
const logged = async (result) => (await reviews()).log.filter((row) => row.result === result);
const sms = () => db.prepare("SELECT text FROM smsMessages WHERE phone = '+919800000099' AND text NOT LIKE '%overflow%'").all().map((row) => row.text);
const ago = (seconds) => new Date(Date.now() - seconds * 1000).toISOString();
const notHeardFor = (id, seconds) => db.prepare("UPDATE drivers SET heartbeatAt = ? WHERE id = ?").run(ago(seconds), id);
async function assign(id, driverIds) {
  const { data } = await boss("POST", `/fleet/drivers/${id}/handover/plan`, { driverIds });
  const plan = Object.fromEntries((data.moves ?? []).map((move) => [move.binId, move.driverId]));
  return boss("POST", `/fleet/drivers/${id}/handover`, { reason: "Off duty", driverIds, plan });
}

beforeEach(async () => {
  await boss("POST", "/reset");
  await boss("PUT", "/settings", { handlerPhones: "+919800000099" });
  db.exec("DELETE FROM smsMessages; UPDATE drivers SET lat = 18.984, lng = 72.843"); // everybody at the depot
});

test("off duty with uncollected dustbins: the handler is told at once, and nothing moves for 5 minutes", async (context) => {
  await duty(D1, true);
  await duty(D2, true);
  assert.deepEqual([await alerts(), await urgent()], [[], []]);
  await duty(D1, false);
  const [alert, ...others] = await alerts();
  assert.deepEqual([alert.driverId, alert.driverName, alert.pending, alert.details, others], ["D1", "Asha Patil", 5, { cause: "offDuty", type: "shiftEnded" }, []]);
  assert.deepEqual(await urgent(), [alert.number]);

  context.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  context.mock.timers.setTime(Date.parse(alert.createdAt) + 299_000);
  await D2("GET", "/my/route");
  tick();
  assert.deepEqual([await stopsOf("D1"), await stopsOf("D2")], [FULL, []]);
  assert.deepEqual((await alerts()).map((item) => item.number), [alert.number]); // still the same one
  context.mock.timers.setTime(Date.parse(alert.createdAt) + 301_000);
  tick();
  assert.deepEqual([await stopsOf("D1"), await stopsOf("D2"), await alerts()], [[], FULL, []]);
});

test("off duty with nothing to collect: no alert", async () => {
  await duty(D1, true);
  await duty(D2, true);
  await duty(D2, false);
  tick();
  assert.deepEqual([await alerts(), sms()], [[], []]);
});

test("no heartbeat for 1 minute: connection lost, one alert, and it goes away when the driver is heard again", async () => {
  await duty(D1, true);
  await duty(D2, true);
  notHeardFor("D1", 57);
  tick();
  assert.deepEqual(await alerts(), []);
  notHeardFor("D1", 61);
  tick();
  tick();
  const found = await alerts();
  assert.deepEqual(found.map(({ driverId, pending, details }) => [driverId, pending, details]), [["D1", 5, { cause: "connectionLost" }]]);
  assert.equal((await fleet()).drivers.find((driver) => driver.id === "D1").isSilent, true);
  notHeardFor("D1", 3600);
  tick();
  assert.deepEqual([(await alerts()).length, await stopsOf("D1"), await stopsOf("D2")], [1, FULL, []]);

  await D1("GET", "/my/route"); // back
  assert.deepEqual([await alerts(), await urgent(), await stopsOf("D1")], [[], [], FULL]);
  notHeardFor("D1", 61);
  tick();
  assert.notEqual((await alerts())[0].number, found[0].number); // another incident, another alert
});

test("back on duty before anybody was assigned: the alert goes away and the driver keeps every dustbin", async () => {
  await duty(D1, true);
  await duty(D2, true);
  await duty(D1, false);
  const before = (await fleet()).routes.D1.stops;
  await duty(D1, true);
  tick();
  assert.deepEqual([await alerts(), (await fleet()).routes.D1.stops, await stopsOf("D2")], [[], before, []]);
});

test("back on duty while the handler still looks at the alert: the old plan is refused", async () => {
  await duty(D1, true);
  await duty(D2, true);
  await duty(D1, false);
  const [{ number }] = await alerts();
  const { moves } = (await boss("POST", "/fleet/drivers/D1/handover/plan", { driverIds: ["D2"] })).data;
  const body = { reason: "Off duty", driverIds: ["D2"], alert: number, plan: Object.fromEntries(moves.map((move) => [move.binId, move.driverId])) };
  await duty(D1, true);
  const { code, data } = await boss("POST", "/fleet/drivers/D1/handover", body);
  assert.deepEqual([code, data.code, await stopsOf("D1")], [409, "planChanged", FULL]);
  await duty(D1, false);
  assert.equal((await boss("POST", "/fleet/drivers/D1/handover", { ...body, alert: (await alerts())[0].number })).code, 200);
});

test("going on duty never takes assigned dustbins from somebody else", async () => {
  await duty(D1, true);
  await duty(D1, false);
  await duty(D2, true);
  assert.deepEqual([await stopsOf("D1"), await stopsOf("D2")], [FULL, []]);
  await duty(D1, true);
  await duty(D3, true);
  tick();
  assert.deepEqual([await stopsOf("D1"), await stopsOf("D2"), await stopsOf("D3")], [FULL, [], []]);
});

test("nobody available: nothing can be assigned and the alert stays open", async () => {
  await duty(D1, true);
  await duty(D1, false);
  const { code, data } = await assign("D1", ["D2"]);
  assert.deepEqual([code, data.code], [409, "chooseOnline"]);
  tick();
  assert.deepEqual([(await alerts()).length, await stopsOf("D1")], [1, FULL]);
  await duty(D2, true);
  await boss("PUT", "/fleet/drivers/D2", { maxStops: 1 });
  await boss("PATCH", "/bins/B001/fill", { fillPercentage: 90 }); // D2 has all the stops they may have
  assert.equal((await assign("D1", ["D2"])).data.code, "nobodyCanTake");
  assert.deepEqual([(await alerts()).length, await stopsOf("D1"), await stopsOf("D2")], [1, FULL, ["B001"]]);
  await boss("PUT", "/fleet/drivers/D2", { maxStops: 30 });
});

test("after everything was assigned the alert is gone; after a part of it the same alert stays with the rest", async () => {
  await boss("PUT", "/fleet/trucks/T2", { capacityL: 500 });
  await duty(D1, true);
  await duty(D2, true);
  await duty(D1, false);
  const [{ number }] = await alerts();
  assert.equal((await assign("D1", ["D2"])).code, 200);
  assert.deepEqual((await alerts()).map((alert) => [alert.number, alert.pending]), [[number, 3]]);
  await duty(D3, true);
  assert.equal((await assign("D1", ["D3"])).code, 200);
  assert.deepEqual([await alerts(), await urgent(), sms().length], [[], [], 1]);
  assert.equal((await logged("handover")).length, 5);
  await boss("PUT", "/fleet/trucks/T2", { capacityL: 5000 });
});

test("a driver without a connection is off duty after their dustbins were assigned", async () => {
  await duty(D1, true);
  await duty(D2, true);
  notHeardFor("D1", 61);
  tick();
  await assign("D1", ["D2"]);
  assert.equal((await fleet()).drivers.find((driver) => driver.id === "D1").isOnline, false);
  await D1("GET", "/my/route");
  tick();
  assert.deepEqual([await alerts(), await stopsOf("D1"), await stopsOf("D2")], [[], [], FULL]);
});

test("released and reassigned stops count too", async () => {
  await duty(D1, true);
  await duty(D2, true);
  await duty(D1, false);
  await boss("PUT", "/fleet/stops/B005", { driverId: "D2" });
  assert.equal((await alerts())[0].pending, 4);
  await boss("POST", "/fleet/drivers/D1/release");
  assert.deepEqual([await alerts(), await stopsOf("D2")], [[], FULL]);
});

test("dustbins that are being checked are not pending, until the handler rejects the pickup", async () => {
  await boss("PUT", "/fleet/drivers/D1", { maxStops: 1 });
  await duty(D1, true);
  const [binId] = await stopsOf("D1");
  await D1("POST", `/my/stops/${binId}/collect`, {});
  await duty(D1, false);
  tick();
  assert.deepEqual(await alerts(), []);
  await decide(boss, binId, false);
  tick();
  assert.deepEqual((await alerts()).map((alert) => alert.pending), [1]);
  await boss("PUT", "/fleet/drivers/D1", { maxStops: 30 });
});

test("an SMS for each incident, with the number of dustbins", async () => {
  await duty(D1, true);
  await duty(D1, false);
  tick();
  assert.equal(sms().length, 1);
  assert.match(sms()[0], /Asha Patil is offline with 5 bins pending\. Please assign a driver as early as possible\..*shift ended.*\+919800000010/);
  await duty(D1, true);
  notHeardFor("D1", 61);
  tick();
  tick();
  assert.equal(sms().length, 2);
  assert.match(sms()[1], /connection lost/);
});

test("every alert is in the log", async () => {
  await duty(D1, true);
  await duty(D1, false);
  tick();
  await duty(D1, true);
  notHeardFor("D1", 61);
  tick();
  const rows = await logged("driverAway");
  assert.deepEqual(rows.map((row) => [row.driverName, row.reason, row.actor]), [["Asha Patil", "connectionLost", "system"], ["Asha Patil", "shiftEnded", "driver-D1"]]);
});

test("the handler cannot close an alert while dustbins are pending", async () => {
  await duty(D1, true);
  await duty(D1, false);
  const [{ number }] = await alerts();
  const { code, data } = await boss("POST", `/alerts/${number}/seen`);
  assert.deepEqual([code, data.code, (await alerts()).length], [409, "stillPending", 1]);
  assert.equal((await D1("GET", "/alerts/urgent")).code, 403);
});

test("a restart of the backend: drivers get their minute again, and an open alert is not repeated", async () => {
  await duty(D1, true);
  notHeardFor("D1", 3600);
  afterRestart();
  tick();
  assert.deepEqual(await alerts(), []);
  notHeardFor("D1", 61);
  tick();
  const [{ number }] = await alerts();
  afterRestart();
  tick();
  assert.deepEqual([(await alerts()).map((alert) => alert.number), sms().length], [[number], 1]);
});

test("the settings for the automatic handover are gone", async () => {
  const { limits, ranges } = (await boss("GET", "/settings")).data;
  for (const name of ["handoverMinutes", "handoverKm"]) assert.ok(!(name in limits) && !(name in ranges), name);
});
