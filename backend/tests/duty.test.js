// Only the assigned driver who is on duty can mark a stop as collected. A pickup that was saved without
// a connection counts only if it was made on duty.
import { test, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { db, loginAs, stop, PASSWORD } from "./helpers.js";

after(stop);
const boss = await loginAs("boss", "handler");
await boss("PUT", "/fleet/drivers/D1", { username: "asha", password: PASSWORD });
await boss("PUT", "/fleet/drivers/D2", { username: "ravi", password: PASSWORD });
const D1 = await loginAs("asha");
const D2 = await loginAs("ravi");

const duty = (who, isOnline) => who("PUT", "/my/duty", { isOnline, ...(!isOnline && { type: "shiftEnded" }) });
const collect = (who, id, body = {}) => who("POST", `/my/stops/${id}/collect`, body);
const late = (minutes) => ({ actionId: randomUUID(), at: ago(minutes), confirmed: true });
const ago = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();
const statusOf = async (id) => (await boss("GET", `/bins/${id}`)).data.status;
const alerts = async () => (await boss("GET", "/reviews")).data.alerts.filter((alert) => alert.kind !== "driverAway").map(({ kind, binId, driverName }) => [kind, binId, driverName]);

// D1 was on duty from 60 to 30 minutes ago, had the stops all that time, and is off duty now.
async function workedEarlier() {
  await duty(D1, true);
  await duty(D1, false);
  db.prepare("UPDATE dutyPeriods SET startedAt = ?, endedAt = ? WHERE driverId = 'D1'").run(ago(60), ago(30));
  db.prepare("UPDATE assignments SET assignedAt = ?").run(ago(60));
}

beforeEach(() => boss("POST", "/reset"));

test("off duty: the request is refused and nothing changes", async () => {
  await duty(D1, true);
  await duty(D1, false);
  const { code, data } = await collect(D1, "B005");
  assert.deepEqual([code, data.code], [409, "offDuty"]);
  assert.equal(await statusOf("B005"), "Collection Required");
  assert.equal((await boss("GET", "/reviews")).data.verifications.length, 0);
  await duty(D1, true);
  assert.equal((await collect(D1, "B005")).code, 200);
});

test("off duty because the handler switched the driver off: refused too", async () => {
  await duty(D1, true);
  await boss("PUT", "/fleet/drivers/D1/duty", { isOnline: false });
  assert.equal((await collect(D1, "B005")).data.code, "offDuty");
});

test("on duty but another driver's stop: refused", async () => {
  await duty(D1, true);
  await duty(D2, true);
  assert.deepEqual([(await collect(D2, "B005")).code, await statusOf("B005")], [403, "Collection Required"]);
});

test("a saved pickup from the time on duty counts, also when it arrives off duty", async () => {
  await workedEarlier();
  assert.equal((await collect(D1, "B005", late(40))).code, 200);
  assert.equal(await statusOf("B005"), "Verifying");
});

test("a saved pickup from the time off duty is refused, and the handler is told once", async () => {
  await workedEarlier();
  const action = late(20);
  assert.equal((await collect(D1, "B005", action)).data.code, "offDuty");
  assert.equal((await collect(D1, "B005", action)).data.code, "offDuty");
  assert.equal(await statusOf("B005"), "Collection Required");
  assert.deepEqual(await alerts(), [["offDutyCollect", "B005", "Asha Patil"]]);
});

test("being on duty again does not make an earlier pickup off duty count", async () => {
  await workedEarlier();
  await duty(D1, true);
  assert.equal((await collect(D1, "B005", late(20))).data.code, "offDuty");
  assert.equal((await collect(D1, "B005", late(70))).data.code, "offDuty"); // before the first time on duty
  assert.equal((await collect(D1, "B005", late(40))).code, 200);
});

test("pressed just before going off duty, but it arrived just after: it counts", async () => {
  await duty(D1, true);
  db.prepare("UPDATE dutyPeriods SET startedAt = ?").run(ago(5));
  const at = ago(0.1);
  await duty(D1, false);
  assert.equal((await collect(D1, "B005", { actionId: randomUUID(), at })).code, 200);
});

// ---- What the handler cannot do ----

test("no address lets the handler mark a stop as collected", async () => {
  await duty(D1, true);
  assert.equal((await collect(boss, "B005")).code, 403);
  for (const [method, path, body] of [
    ["PATCH", "/bins/B005/status", { status: "Collected" }],
    ["PUT", "/bins/B005", { status: "Collected" }],
    ["POST", "/bins", { location: "X", latitude: 18.9, longitude: 72.8, fillPercentage: 5, status: "Collected" }],
  ]) assert.equal((await boss(method, path, body)).code, 400, `${method} ${path}`);
  await boss("PATCH", "/bins/B005/fill", { fillPercentage: 0 });
  assert.equal(await statusOf("B005"), "Collection Required");
});

test("a stop under review can only be approved or rejected: not released, moved or lost with its driver", async () => {
  await duty(D1, true);
  await duty(D2, true);
  await collect(D1, "B005"); // no GPS: the handler must decide
  for (const [method, path, body] of [
    ["POST", "/fleet/stops/B005/release"], ["PUT", "/fleet/stops/B005", { driverId: "D2" }],
    ["PATCH", "/bins/B005/status", { status: "Pending" }],
  ]) assert.equal((await boss(method, path, body)).code, 409, `${method} ${path}`);
  assert.deepEqual([(await boss("DELETE", "/fleet/drivers/D1")).data.code, await statusOf("B005")], ["driverChecked", "Verifying"]);
});
