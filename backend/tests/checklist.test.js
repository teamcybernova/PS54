// The checklist before a shift.
import { test, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { db, GOOD_TRUCK, loginAs, PASSWORD, send, stop } from "./helpers.js";

after(stop);
const boss = await loginAs("boss", "handler");
const driver = async (id, username) => {
  await boss("PUT", `/fleet/drivers/${id}`, { username, password: PASSWORD });
  return (await loginAs(username)).call; // without the automatic checklist of the other tests
};
const D1 = await driver("D1", "asha");
const D2 = await driver("D2", "ravi");

const goOn = async (who = D1) => { const { code, data } = await who("PUT", "/my/duty", { isOnline: true }); return data.code ?? code; };
const goOff = (who = D1) => who("PUT", "/my/duty", { isOnline: false, type: "shiftEnded" });
const fill = (changes = {}, note, who = D1) => who("POST", "/my/checklist", { items: { ...GOOD_TRUCK.items, ...changes }, note });
const waiting = async () => (await boss("GET", "/reviews")).data.checklists;
const decide = async (approve, reason = "Checked at the depot") => boss("POST", `/checklists/${(await waiting())[0].number}`, { approve, reason });
const mine = async (who = D1) => (await who("GET", "/my/route")).data.checklist;

beforeEach(() => boss("POST", "/fleet/reset"));

test("no duty without a checklist, and one checklist is for one shift", async () => {
  assert.equal(await goOn(), "needsChecklist");
  assert.deepEqual([(await fill()).data.state, await goOn()], ["passed", 200]);
  assert.equal((await fill()).code, 409); // already on duty
  await goOff();
  assert.equal(await goOn(), "needsChecklist");
});

test("a failed part: the handler is told, and duty is blocked until the handler approves", async () => {
  await boss("PUT", "/settings", { handlerPhones: "+919800000009" });
  const { data } = await fill({ brakes: false }, "Soft pedal");
  assert.deepEqual([data.state, data.isUsable], ["waiting", false]);
  assert.match(db.prepare("SELECT text FROM smsMessages ORDER BY number DESC").get().text, /Asha.*brakes/);
  assert.deepEqual((await boss("GET", "/alerts/urgent")).data.checklists.length, 1);
  const [item] = await waiting();
  assert.deepEqual([item.driverId, item.items.brakes, item.items.fuel, item.note], ["D1", false, true, "Soft pedal"]);

  assert.equal(await goOn(), "checklistWaits");
  assert.equal((await fill()).data.code, "checklistWaits"); // no second try with better answers
  assert.equal((await boss("PUT", "/fleet/drivers/D1/duty", { isOnline: true })).data.code, "checklistBlocks");
  assert.equal((await decide(true, "")).data.code, "needsReason");
  await decide(true);
  assert.deepEqual([(await mine()).state, await goOn()], ["approved", 200]);
  await boss("PUT", "/settings", { handlerPhones: "" });
});

test("rejected: the handler decides again after the repair, whoever drives the truck", async () => {
  await fill({ tyres: false });
  await decide(false, "Change the tyre");
  assert.deepEqual([(await mine()).state, (await mine()).reason], ["rejected", "Change the tyre"]);
  assert.equal(await goOn(), "needsChecklist");
  assert.equal((await boss("PUT", "/fleet/drivers/D1/duty", { isOnline: true })).data.code, "checklistBlocks");

  const { drivers } = (await boss("GET", "/fleet")).data;
  const truckId = drivers.find(({ id }) => id === "D1").assignedTruckId;
  await boss("PUT", "/fleet/drivers/D1", { truckId: null });
  await boss("PUT", "/fleet/drivers/D2", { truckId });
  assert.equal((await fill({}, undefined, D2)).data.state, "waiting"); // everything is OK, but nobody confirmed the repair
  assert.equal(await goOn(D2), "checklistWaits");
  await decide(true);
  assert.equal(await goOn(D2), 200);
  await goOff(D2);
  assert.equal((await fill({}, undefined, D2)).data.state, "passed");
});

test("a driver on duty cannot be moved to a truck with a known problem", async () => {
  await fill({ brakes: false });
  const truckId = (await boss("GET", "/fleet")).data.drivers.find(({ id }) => id === "D1").assignedTruckId;
  await boss("PUT", "/fleet/drivers/D1", { truckId: null });
  await fill({}, undefined, D2);
  assert.equal(await goOn(D2), 200);
  assert.equal((await boss("PUT", "/fleet/drivers/D2", { truckId })).data.code, "checklistBlocks");
});

test("an old checklist does not count", async (t) => {
  await fill();
  const later = Date.now() + 5 * 3_600_000;
  t.mock.method(Date, "now", () => later);
  assert.equal(await goOn(), "needsChecklist");
});

test("the handler can put a driver on duty without a checklist, and it is written down", async () => {
  assert.equal((await boss("PUT", "/fleet/drivers/D1/duty", { isOnline: true })).code, 200);
  const [row] = (await boss("GET", "/reviews")).data.log;
  assert.deepEqual([row.result, row.driverName, row.actor], ["dutyUnchecked", "Asha Patil", "boss"]);
});

test("every checklist is saved, for the handler only", async () => {
  await fill();
  await fill({ lift: false });
  await decide(false);
  const { data } = await boss("GET", "/checklists");
  assert.deepEqual(data.map(({ state, decidedBy }) => [state, decidedBy]), [["rejected", "boss"], ["passed", null]]);
  assert.equal((await D1("GET", "/checklists")).code, 403);
  assert.equal((await D1("POST", "/checklists/1", { approve: true, reason: "I say so" })).code, 403);
  assert.equal((await send("POST", "/my/checklist", { body: GOOD_TRUCK })).code, 401);
});

test("wrong input", async () => {
  for (const items of [undefined, {}, { ...GOOD_TRUCK.items, lift: "yes" }]) assert.equal((await D1("POST", "/my/checklist", { items })).code, 400);
  assert.equal((await fill({}, "x".repeat(201))).code, 400);
  await boss("PUT", "/fleet/drivers/D1", { truckId: null });
  assert.equal((await fill()).data.code, "needsTruck");
});
