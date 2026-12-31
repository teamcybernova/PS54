// "Hand over": the handler gives the stops of one driver to others, after seeing who gets what.
import { test, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { db, loginAs, stop, PASSWORD } from "./helpers.js";
import { tick } from "../services/watchService.js";

after(stop);
const boss = await loginAs("boss", "handler");
const drivers = {};
for (const id of ["D1", "D2", "D3"]) {
  await boss("PUT", `/fleet/drivers/${id}`, { username: `driver-${id}`, password: PASSWORD, phone: `+9198000000${id[1]}0` });
  drivers[id] = await loginAs(`driver-${id}`);
}
const { D1, D2, D3 } = drivers;
const FULL = ["B003", "B004", "B005", "B011", "B014"];
const duty = (who, isOnline) => who("PUT", "/my/duty", { isOnline });
const fleet = async () => (await boss("GET", "/fleet")).data;
const stopsOf = async (id) => (await fleet()).routes[id].stops.toSorted();
const driver = async (id) => (await fleet()).drivers.find((item) => item.id === id);
const log = async () => (await boss("GET", "/reviews")).data.log.filter((row) => row.result === "handover");
const ago = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();
const plan = async (id, options = {}) => (await boss("POST", `/fleet/drivers/${id}/handover/plan`, options)).data;
const planned = ({ moves }) => Object.fromEntries(moves.map((move) => [move.binId, move.driverId]));
// Does what the window does: shows the plan, then confirms exactly that.
async function handOver(id, options = {}) {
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

test("High only is the default; all stops takes the others too", async () => {
  await duty(D1, true);
  await boss("PUT", "/bins/B001", { status: "Collection Required" }); // 25%: Low
  await duty(D2, true);
  const high = await plan("D1");
  assert.deepEqual([high.moves.length, high.stuck], [5, [{ binId: "B001", reason: "notHigh" }]]);
  const all = await plan("D1", { scope: "all" });
  assert.deepEqual([all.moves.length, all.stuck], [6, []]);
  await handOver("D1");
  assert.deepEqual(await stopsOf("D1"), ["B001"]);
  await handOver("D1", { scope: "all" }); // also from a driver who is off duty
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
  const { stuck } = await plan("D1", { scope: "all" });
  assert.deepEqual(stuck.toSorted((a, b) => a.binId.localeCompare(b.binId)), [
    { binId: "B003", reason: "checked" }, { binId: "B004", reason: "reported" }, { binId: "B005", reason: "checked" },
  ]);
  assert.equal((await handOver("D1", { scope: "all" })).code, 200);
  assert.deepEqual([await stopsOf("D1"), await stopsOf("D2")], [["B003", "B004", "B005"], ["B011", "B014"]]);
  assert.equal((await boss("GET", "/bins/B003")).data.status, "Partly collected");
});

test("a chosen driver gets everything that fits; the best driver is chosen otherwise", async () => {
  await duty(D1, true);
  await duty(D2, true);
  await duty(D3, true);
  const chosen = await plan("D1", { driverId: "D3" });
  assert.deepEqual([chosen.moves.length, new Set(chosen.moves.map((move) => move.driverId))], [5, new Set(["D3"])]);
  assert.deepEqual(new Set((await plan("D1")).moves.map((move) => move.driverId)), new Set(["D2", "D3"])); // shared out
  await handOver("D1", { driverId: "D3" });
  assert.deepEqual([await stopsOf("D2"), await stopsOf("D3")], [[], FULL]);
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
  const { moves, stuck } = await plan("D1");
  assert.deepEqual([moves, stuck.map((item) => item.reason)], [[], Array(5).fill("noDriver")]);
  const { code, data } = await handOver("D1");
  assert.deepEqual([code, data.code], [409, "nobodyCanTake"]);
  assert.deepEqual([await stopsOf("D1"), (await driver("D1")).isOnline, await log()], [FULL, true, []]);
  await duty(D2, true);
  db.prepare("UPDATE drivers SET heartbeatAt = ? WHERE id = 'D2'").run(ago(6)); // on duty, but silent
  assert.deepEqual((await plan("D1")).stuck.map((item) => item.reason), Array(5).fill("silent"));
});

test("a reason is needed, and the values are checked", async () => {
  await duty(D1, true);
  await duty(D2, true);
  for (const reason of ["", "  ", "ab", 5, "x".repeat(201), null]) assert.equal((await handOver("D1", { reason })).data.code, "needsReason", String(reason));
  assert.equal((await boss("POST", "/fleet/drivers/D1/handover/plan", { scope: "some" })).code, 400);
  assert.equal((await boss("POST", "/fleet/drivers/D1/handover/plan", { driverId: "D3" })).data.code, "chooseOnline");
  assert.equal((await boss("POST", "/fleet/drivers/D1/handover/plan", { driverId: "D1" })).data.code, "chooseOnline");
  assert.equal((await boss("POST", "/fleet/drivers/D9/handover/plan", {})).code, 404);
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
  const { code, data } = await boss("POST", "/fleet/drivers/D1/handover", { reason: "Truck broke down", plan: seen });
  assert.deepEqual([code, data.code, await stopsOf("D1")], [409, "planChanged", FULL]);
  assert.equal((await boss("POST", "/fleet/drivers/D1/handover", { reason: "Truck broke down" })).data.code, "planChanged");
});

// ---- Together with the automatic handover ----

const awayFor = (id, minutes) => db.prepare("UPDATE drivers SET offDutyAt = ?, heartbeatAt = ? WHERE id = ?").run(ago(minutes), ago(minutes), id);

test("the countdown to the automatic handover", async () => {
  await duty(D1, true);
  assert.equal((await driver("D1")).handoverMs, null); // on duty and heard
  awayFor("D1", 2); // on duty, but not heard from
  const near = (value, minutes) => assert.ok(Math.abs(value - minutes * 60_000) < 5000, String(value));
  near((await driver("D1")).handoverMs, 3);
  await duty(D1, false);
  near((await driver("D1")).handoverMs, 5);
  awayFor("D1", 9);
  assert.equal((await driver("D1")).handoverMs, 0); // due: it is tried again and again
  assert.equal((await driver("D3")).handoverMs, null); // no stops
});

test("manual and automatic at the same time: every stop moves once", async () => {
  await duty(D1, true);
  await duty(D2, true);
  await duty(D3, true);
  await duty(D1, false);
  awayFor("D1", 6);
  const body = { reason: "Truck broke down", plan: planned(await plan("D1")) };
  const answers = Promise.all([1, 2, 3].map(() => boss("POST", "/fleet/drivers/D1/handover", body)));
  for (let i = 0; i < 5; i++) { tick(); await new Promise(setImmediate); }
  const codes = (await answers).map((answer) => answer.code);
  assert.ok(codes.filter((code) => code === 200).length <= 1, codes.join());
  assert.deepEqual((await log()).map((row) => row.binId).toSorted(), FULL); // one line for each stop, whoever was first
  assert.deepEqual([await stopsOf("D1"), [...(await stopsOf("D2")), ...(await stopsOf("D3"))].toSorted()], [[], FULL]);
});

test("the automatic handover first: the handler's old plan is refused", async () => {
  await duty(D1, true);
  await duty(D2, true);
  await duty(D1, false);
  const seen = planned(await plan("D1"));
  awayFor("D1", 6);
  tick();
  const { code } = await boss("POST", "/fleet/drivers/D1/handover", { reason: "Truck broke down", plan: seen });
  assert.deepEqual([code, await stopsOf("D2"), (await log()).length], [409, FULL, 5]);
});

test("the handler first: the timer has nothing left to move, but still counts for stops that stayed", async () => {
  await boss("PUT", "/fleet/trucks/T2", { capacityL: 500 });
  await duty(D1, true);
  await duty(D2, true);
  awayFor("D1", 6);
  await handOver("D1");
  const [first, left] = [await stopsOf("D2"), await stopsOf("D1")];
  assert.deepEqual([first.length, left.length, (await driver("D1")).handoverMs], [2, 3, 0]); // the time away goes on
  await duty(D3, true);
  tick();
  assert.deepEqual([await stopsOf("D2"), await stopsOf("D3"), await stopsOf("D1")], [first, left, []]);
  assert.equal((await log()).length, 5);
  assert.deepEqual((await D3("GET", "/my/route")).data.messages.map(({ kind, details }) => [kind, details.n]), [["handoverIn", 3]]);
});
