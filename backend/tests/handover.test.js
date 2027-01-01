// "Hand over": the handler gives the stops of one driver to others, after seeing who gets what.
import { test, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { db, loginAs, stop, PASSWORD } from "./helpers.js";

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
const driver = async (id) => (await fleet()).drivers.find((item) => item.id === id);
const log = async () => (await boss("GET", "/reviews")).data.log.filter((row) => row.result === "handover");
const ago = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();
const plan = async (id, options = { driverIds: ["D2"] }) => (await boss("POST", `/fleet/drivers/${id}/handover/plan`, options)).data;
const planned = ({ moves = [] }) => Object.fromEntries(moves.map((move) => [move.binId, move.driverId]));
// Does what the window does: shows the plan, then confirms exactly that.
async function handOver(id, { driverIds = ["D2"], ...more } = {}) {
  const options = { driverIds, ...more };
  return boss("POST", `/fleet/drivers/${id}/handover`, { reason: "Truck broke down", ...options, plan: planned(await plan(id, options)) });
}

beforeEach(async () => {
  await boss("POST", "/reset");
  db.exec("DELETE FROM smsMessages; UPDATE drivers SET lat = 18.984, lng = 72.843"); // everybody at the depot
});

test("the plan shows who gets each stop and changes nothing", async () => {
  await duty(D1, true);
  await duty(D2, true);
  const { moves, stuck } = await plan("D1");
  assert.deepEqual([moves.map((move) => move.binId).toSorted(), new Set(moves.map((move) => move.driverId)), stuck], [FULL, new Set(["D2"]), []]);
  assert.deepEqual([await stopsOf("D1"), await stopsOf("D2"), (await driver("D1")).isOnline], [FULL, [], true]);
});

test("the stops move, the old driver is off duty, everybody is told, and it is logged", async () => {
  await duty(D1, true);
  await duty(D2, true);
  assert.equal((await handOver("D1", { reason: "  Truck broke down " })).code, 200);
  assert.deepEqual([await stopsOf("D1"), await stopsOf("D2")], [[], FULL]);
  const rows = await log();
  assert.deepEqual(rows.map((row) => row.binId).toSorted(), FULL);
  const { driverName, fromName, reason, note, actor } = rows[0];
  assert.deepEqual([driverName, fromName, reason, note, actor], ["Ravi Shinde", "Asha Patil", "byHandler", "Truck broke down", "boss"]);
  assert.match(db.prepare("SELECT text FROM smsMessages WHERE phone = '+919800000020'").get().text, /new stops: .*B003/);

  // Unavailable until they go on duty again.
  await boss("PATCH", "/bins/B001/fill", { fillPercentage: 90 });
  await D1("GET", "/my/route"); // their app is still open
  assert.deepEqual([(await driver("D1")).isOnline, await stopsOf("D1"), (await stopsOf("D2")).includes("B001")], [false, [], true]);
  assert.equal((await D1("POST", "/my/stops/B005/collect", {})).code, 409);
  await boss("PATCH", "/bins/B012/fill", { fillPercentage: 90 });
  await duty(D2, false);
  await duty(D1, true);
  await boss("PATCH", "/bins/B008/fill", { fillPercentage: 90 });
  assert.deepEqual(await stopsOf("D1"), ["B008"]);
});

test("both drivers see a message in their app, until they close it", async () => {
  await duty(D1, true);
  await duty(D2, true);
  await handOver("D1");
  const messages = async (who) => (await who("GET", "/my/route")).data.messages;
  const [got] = await messages(D2);
  const [lost] = await messages(D1);
  assert.deepEqual([got.kind, got.details, lost.kind, lost.details], ["handoverIn", { n: 5, name: "Asha Patil" }, "handoverOut", { n: 5 }]);
  assert.equal((await D1("POST", `/my/messages/${got.number}/seen`)).code, 404); // somebody else's
  assert.equal((await D2("POST", `/my/messages/${got.number}/seen`)).code, 200);
  assert.deepEqual([(await messages(D2)).length, (await messages(D1)).length], [0, 1]);
});

test("every pending stop moves, whatever its priority, also from a driver who is off duty", async () => {
  await duty(D1, true);
  await boss("PUT", "/bins/B001", { status: "Collection Required" }); // 25%: Low
  await duty(D2, true);
  await duty(D1, false);
  const { moves, stuck } = await plan("D1");
  assert.deepEqual([moves.length, stuck], [6, []]);
  await handOver("D1");
  assert.deepEqual([await stopsOf("D1"), (await stopsOf("D2")).length], [[], 6]);
});

test("Verifying, Partly collected and reported stops never move, and are listed", async () => {
  await duty(D1, true);
  await duty(D2, true);
  await D1("POST", "/my/stops/B005/collect", {});
  await D1("POST", "/my/stops/B003/collect", {});
  db.exec("UPDATE bins SET status = 'Partly collected' WHERE id = 'B003'; UPDATE verifications SET state = 'partly' WHERE binId = 'B003'");
  await D1("POST", "/my/stops/B004/problem", { type: "blocked" });
  await D1("POST", "/my/stops/B011/problem", { type: "breakdown" }); // that is about the truck: another one can go
  const { stuck } = await plan("D1");
  assert.deepEqual(stuck.toSorted((a, b) => a.binId.localeCompare(b.binId)), [
    { binId: "B003", reason: "checked" }, { binId: "B004", reason: "reported" }, { binId: "B005", reason: "checked" },
  ]);
  assert.equal((await handOver("D1")).code, 200);
  assert.deepEqual([await stopsOf("D1"), await stopsOf("D2")], [["B003", "B004", "B005"], ["B011", "B014"]]);
  assert.equal((await boss("GET", "/bins/B003")).data.status, "Partly collected");
});

test("one or more chosen drivers share the stops, and nobody else gets any", async () => {
  await duty(D1, true);
  await duty(D2, true);
  await duty(D3, true);
  const receivers = async (driverIds) => new Set((await plan("D1", { driverIds })).moves.map((move) => move.driverId));
  assert.deepEqual([await receivers(["D3"]), await receivers(["D2", "D3"])], [new Set(["D3"]), new Set(["D2", "D3"])]);
  await handOver("D1", { driverIds: ["D2", "D3"] });
  const [second, third] = [await stopsOf("D2"), await stopsOf("D3")];
  assert.ok(second.length > 0 && third.length > 0);
  assert.deepEqual([...second, ...third].toSorted(), FULL); // each stop has one driver
});

test("two handlers confirm at the same time: every stop moves once", async () => {
  await duty(D1, true);
  await duty(D2, true);
  await duty(D3, true);
  const answers = await Promise.all(["D2", "D3", "D2"].map((id) => handOver("D1", { driverIds: [id] })));
  assert.equal(answers.filter((answer) => answer.code === 200).length, 1);
  assert.deepEqual([[...(await stopsOf("D2")), ...(await stopsOf("D3"))].toSorted(), (await log()).length], [FULL, 5]);
});

test("a full truck, a full shift and a stop limit are respected, and the rest is listed", async () => {
  await duty(D1, true);
  await duty(D2, true);
  await boss("PUT", "/fleet/trucks/T2", { capacityL: 500 });
  const full = await plan("D1");
  assert.deepEqual([full.moves.length, full.stuck.length, full.stuck[0].reason], [2, 3, "nextTrip"]);
  await boss("PUT", "/fleet/trucks/T2", { capacityL: 5000 });
  await boss("PUT", "/fleet/drivers/D2", { maxStops: 1 });
  assert.deepEqual((await plan("D1")).stuck.map((item) => item.reason), Array(4).fill("stopLimit"));
  await boss("PUT", "/fleet/drivers/D2", { maxStops: 30, shiftMinutes: 30 });
  db.prepare("UPDATE drivers SET shiftStartedAt = ? WHERE id = 'D2'").run(ago(29));
  assert.deepEqual((await plan("D1")).stuck.map((item) => item.reason), Array(5).fill("shiftLimit"));
  await boss("PUT", "/fleet/drivers/D2", { shiftMinutes: 480 });
  await boss("PUT", "/fleet/trucks/T2", { capacityL: 500 });
  await handOver("D1");
  assert.deepEqual([(await stopsOf("D1")).length, (await stopsOf("D2")).length], [3, 2]);
});

test("nobody available: nothing moves and the driver stays as they were", async () => {
  await duty(D1, true);
  const { code, data } = await handOver("D1");
  assert.deepEqual([code, data.code], [409, "chooseOnline"]);
  assert.deepEqual([await stopsOf("D1"), (await driver("D1")).isOnline, await log()], [FULL, true, []]);
  await duty(D2, true);
  db.prepare("UPDATE drivers SET heartbeatAt = ? WHERE id = 'D2'").run(ago(1.1)); // on duty, but not heard from
  assert.deepEqual((await plan("D1")).stuck.map((item) => item.reason), Array(5).fill("silent"));
  await boss("PUT", "/fleet/drivers/D2", { maxStops: 1 });
  await D2("GET", "/my/route");
  await boss("PATCH", "/bins/B001/fill", { fillPercentage: 90 });
  assert.equal((await handOver("D1")).data.code, "nobodyCanTake");
  await boss("PUT", "/fleet/drivers/D2", { maxStops: 30 });
});

test("a reason is needed, and the values are checked", async () => {
  await duty(D1, true);
  await duty(D2, true);
  for (const reason of ["", "  ", "ab", 5, "x".repeat(201), null]) assert.equal((await handOver("D1", { reason })).data.code, "needsReason", String(reason));
  const code = async (id, driverIds) => (await boss("POST", `/fleet/drivers/${id}/handover/plan`, { driverIds })).data.code;
  for (const driverIds of [undefined, [], "D2", [5], [null]]) assert.equal(await code("D1", driverIds), "pickDrivers", String(driverIds));
  for (const driverIds of [["D3"], ["D1"], ["D2", "D3"], ["D9"]]) assert.equal(await code("D1", driverIds), "chooseOnline", String(driverIds));
  assert.equal((await boss("POST", "/fleet/drivers/D9/handover/plan", { driverIds: ["D2"] })).code, 404);
  assert.deepEqual(await stopsOf("D1"), FULL);
});

test("only the handler", async () => {
  await duty(D1, true);
  await duty(D2, true);
  for (const path of ["/fleet/drivers/D1/handover/plan", "/fleet/drivers/D1/handover"]) assert.equal((await D2("POST", path, { reason: "Mine now" })).code, 403);
});

test("if something changed after the handler looked, nothing moves", async () => {
  await duty(D1, true);
  await duty(D2, true);
  const seen = planned(await plan("D1"));
  await D1("POST", "/my/stops/B005/collect", {});
  const { code, data } = await boss("POST", "/fleet/drivers/D1/handover", { reason: "Truck broke down", driverIds: ["D2"], plan: seen });
  assert.deepEqual([code, data.code, await stopsOf("D1")], [409, "planChanged", FULL]);
  assert.equal((await boss("POST", "/fleet/drivers/D1/handover", { reason: "Truck broke down", driverIds: ["D2"] })).data.code, "planChanged");
});
