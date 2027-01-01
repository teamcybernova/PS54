// Segregation: a dustbin has one type of waste, and a truck takes only the types that it accepts.
import { test, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { db, loginAs, PASSWORD, stop } from "./helpers.js";
import { assignRoutesToOnlineDrivers, assignTogether } from "../services/dispatch.js";
import { assignExpired } from "../services/handoverService.js";
import { runSensorUpdate } from "../services/sensorService.js";

after(stop);
const boss = await loginAs("boss", "handler");
const drivers = {};
for (const [id, username] of [["D1", "asha"], ["D2", "ravi"], ["D3", "imran"]]) {
  await boss("PUT", `/fleet/drivers/${id}`, { username, password: PASSWORD });
  drivers[id] = await loginAs(username);
}
const fleet = async () => (await boss("GET", "/fleet")).data;
const on = (id) => drivers[id]("PUT", "/my/duty", { isOnline: true });
const off = (id) => drivers[id]("PUT", "/my/duty", { isOnline: false, type: "shiftEnded" });
const accepts = (id, types) => boss("PUT", `/fleet/trucks/${id}`, { accepts: types });
const ownerOf = async (binId) => Object.entries((await fleet()).routes).find(([, route]) => route.stops.includes(binId))?.[0] ?? null;
const why = async (binId) => (await fleet()).waiting.find((item) => item.binId === binId);
// Every stop of every route must be allowed.
async function checkAll() {
  const { routes, drivers: list, trucks } = await fleet();
  const bins = (await boss("GET", "/bins")).data;
  for (const driver of list) {
    const truck = trucks.find((item) => item.id === driver.assignedTruckId);
    for (const id of routes[driver.id].stops) assert.ok(truck.accepts.includes(bins.find((bin) => bin.id === id).wasteType), `${id} with ${driver.id}`);
  }
}
// D1 takes only wet waste, D2 only dry waste.
async function split() {
  await accepts("T1", ["wet"]); await accepts("T2", ["dry"]);
  await on("D1"); await on("D2");
}

beforeEach(async () => {
  await boss("POST", "/reset");
  await boss("POST", "/fleet/reset");
});

test("dispatch: only trucks that accept the type, also for later trips, top-ups and a handover", () => {
  const place = { latitude: 19, longitude: 72.8 };
  const bin = (id, wasteType, more) => ({ id, ...place, fillPercentage: 90, wasteType, ...more });
  const driver = (id, types, more) => ({ id, isOnline: true, lat: 19, lng: 72.8, accepts: types, ...more });
  const wet = driver("W", ["wet"]), dry = driver("D", ["dry"]);

  const all = assignRoutesToOnlineDrivers([wet, dry], [bin("B1", "wet"), bin("B2", "dry"), bin("B3", "hazardous")]);
  assert.deepEqual([all.routes, all.reasons], [{ W: ["B1"], D: ["B2"] }, { B3: { reason: "wasteType" } }]);

  const top = assignRoutesToOnlineDrivers([wet], [bin("B1", "wet")], { extra: [bin("B2", "dry"), bin("B3", "wet")], topUpKm: 1 });
  assert.deepEqual(top.routes.W.toSorted(), ["B1", "B3"]);

  // The dry truck is empty, but the wet waste must wait for the wet truck.
  const later = assignRoutesToOnlineDrivers([driver("W", ["wet"], { limitL: 100, usedL: 90 }), driver("D", ["dry"], { limitL: 100 })], [bin("B1", "wet")], { loadOf: () => 50, end: place });
  assert.deepEqual([later.later, later.reasons.B1.driverId], [{ W: [["B1"]] }, "W"]);

  const { routes } = assignTogether([wet, dry], [bin("B1", "wet"), bin("B2", "wet"), bin("B3", "dry")]);
  assert.deepEqual([routes.W.toSorted(), routes.D], [["B1", "B2"], ["B3"]]);
});

test("the sample dustbins go to the right trucks", async () => {
  await split();
  assert.deepEqual([await ownerOf("B003"), await ownerOf("B005")], ["D1", "D2"]);
  await checkAll();
});

test("why a dustbin waits: no truck on duty accepts it, or none in the fleet", async () => {
  await accepts("T1", ["wet"]);
  await on("D1");
  assert.deepEqual(await why("B005"), { binId: "B005", reason: "wasteType", wasteType: "dry", plates: ["MH-01-DEMO-2", "MH-01-DEMO-3", "MH-01-DEMO-4"] });
  await boss("PUT", "/bins/B005", { wasteType: "hazardous" });
  assert.deepEqual((await why("B005")).plates, []);
  await off("D1");
  assert.equal((await why("B005")).reason, "wasteType"); // also while nobody is on duty
  await on("D2");
  assert.equal(await ownerOf("B005"), null);
  await accepts("T2", ["dry", "hazardous"]);
  assert.equal(await ownerOf("B005"), "D2");
});

test("the handler cannot move a stop to a truck that does not accept it", async () => {
  await split();
  assert.equal((await boss("PUT", "/fleet/stops/B003", { driverId: "D2" })).data.code, "wrongType");
  assert.equal(await ownerOf("B003"), "D1");
  await boss("POST", "/fleet/stops/B003/release");
  assert.equal(await ownerOf("B003"), null);
});

test("handing over a route keeps what the other truck does not accept", async () => {
  await on("D1");
  await accepts("T2", ["dry"]);
  await on("D2");
  const stops = (await fleet()).routes.D1.stops;
  const { data } = await boss("POST", "/fleet/drivers/D1/handover/plan", { driverIds: ["D2"] });
  const wet = new Set(["B003", "B014"]);
  assert.ok(stops.some((id) => wet.has(id)) && data.moves.length > 0);
  assert.ok(data.moves.every(({ binId }) => !wet.has(binId)));
  assert.ok(data.stuck.filter(({ binId }) => wet.has(binId)).every((item) => item.reason === "wasteType" && item.drivers[0].reason === "wasteType"));
});

test("the automatic handover respects it too", async () => {
  await on("D1");
  await accepts("T2", ["dry"]);
  await on("D2");
  await off("D1");
  db.exec("UPDATE alerts SET assignAt = '2020-01-01T00:00:00.000Z' WHERE kind = 'driverAway'");
  assignExpired();
  await checkAll();
  assert.equal(await ownerOf("B003"), "D1"); // nobody else may take it
});

test("a change that would break a route is refused", async () => {
  await split();
  assert.equal((await boss("PUT", "/bins/B003", { wasteType: "dry" })).data.code, "typeInUse");
  assert.equal((await accepts("T1", ["dry"])).data.code, "typeInUse");
  await accepts("T3", ["dry"]);
  await boss("PUT", "/fleet/drivers/D3", { truckId: null });
  assert.equal((await boss("PUT", "/fleet/drivers/D1", { truckId: "T3" })).data.code, "typeInUse");
  assert.equal((await boss("GET", "/bins/B003")).data.wasteType, "wet");
  await checkAll();
});

test("wrong input, and trucks and dustbins without a type", async () => {
  for (const types of [[], "wet", ["wet", "paper"], null]) assert.equal((await accepts("T1", types)).data.code, "needsAccepts");
  assert.equal((await boss("PUT", "/bins/B001", { wasteType: "paper" })).code, 400);
  const truck = (await boss("POST", "/fleet/trucks", { plate: "MH-01-AB-1", type: "mini", capacityL: 2000 })).data;
  assert.deepEqual(truck.accepts, ["wet", "dry"]);
  const bin = (await boss("POST", "/bins", { location: "Sion", latitude: 19.04, longitude: 72.86, fillPercentage: 5 })).data;
  assert.equal(bin.wasteType, "dry");
});

test("the simulated truck leaves a type that no truck accepts", async () => {
  await boss("PUT", "/bins/B005", { wasteType: "hazardous" });
  for (let i = 0; i < 10; i++) runSensorUpdate();
  assert.equal((await boss("GET", "/bins/B005")).data.status, "Collection Required");
});
