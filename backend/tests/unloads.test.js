// The dumping site log.
import { test, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { db, decide, loginAs, PASSWORD, send, stop } from "./helpers.js";
import { DEPOT } from "../config.js";

after(stop);
const boss = await loginAs("boss", "handler");
await boss("PUT", "/fleet/drivers/D1", { username: "asha", password: PASSWORD });
const D1 = await loginAs("asha");
const log = async (query = "") => (await boss("GET", `/unloads${query}`)).data;
const press = (id) => D1("POST", `/my/stops/${id}/collect`, { confirmed: true });
const collect = async (id) => { await press(id); await decide(boss, id); };
const depot = { latitude: DEPOT.latitude, longitude: DEPOT.longitude };
const far = { latitude: DEPOT.latitude + 0.01, longitude: DEPOT.longitude };

beforeEach(async () => {
  await boss("POST", "/reset");
  await boss("POST", "/fleet/reset");
  await D1("PUT", "/my/duty", { isOnline: true });
});

test("GPS at the site confirms: truck, driver, time, site, types and volume are saved", async () => {
  await collect("B005"); // dry, 95% of 240 litres
  await collect("B003"); // wet, 90%
  await D1("POST", "/my/unload", depot);
  const { items: [item], count, litres } = await log();
  assert.deepEqual([item.plate, item.driverName, item.site, item.types, item.litres, item.confirmedBy, count, litres],
    ["MH-01-DEMO-1", "Asha Patil", DEPOT.name, { dry: 228, wet: 216 }, 444, "gps", 1, 444]);
  assert.ok(Date.now() - Date.parse(item.at) < 5000 && item.confirmedAt);
  await D1("POST", "/my/unload", depot); // pressed again: nothing was in it
  assert.equal((await log()).count, 1);
});

test("without GPS at the site it waits for the handler", async () => {
  await collect("B005");
  await D1("POST", "/my/unload", far);
  await D1("POST", "/my/unload", far);
  let [item, more] = (await log()).items;
  assert.deepEqual([item.confirmedAt, item.confirmedBy, item.litres, more], [null, null, 228, undefined]);
  await boss("POST", "/fleet/trucks/T1/unloaded");
  const { at } = item;
  [item, more] = (await log()).items;
  assert.deepEqual([item.confirmedBy, item.litres, item.at, more], ["boss", 228, at, undefined]);
  assert.equal((await D1("GET", "/unloads")).code, 403);
  assert.equal((await send("GET", "/unloads")).code, 401);
});

test("driving to the site after all: GPS confirms the same entry, with everything in the truck", async () => {
  await collect("B005");
  await D1("POST", "/my/unload", far);
  await collect("B003");
  await D1("POST", "/my/unload", depot);
  const { items } = await log();
  assert.deepEqual([items.length, items[0].confirmedBy, items[0].litres, items[0].types], [1, "gps", 444, { dry: 228, wet: 216 }]);
});

test("waste that is verified later belongs to the unloading before, and not to the next one", async () => {
  await collect("B005");
  await press("B003"); // in the truck, but not verified yet
  await D1("POST", "/my/unload", depot);
  assert.equal((await log()).items[0].litres, 228);
  await decide(boss, "B003");
  assert.deepEqual((await log()).items[0].types, { dry: 228, wet: 216 });
  await collect("B014"); // wet, 88%
  await D1("POST", "/my/unload", depot);
  const { items } = await log();
  assert.deepEqual(items.map((item) => item.litres).toSorted((a, b) => a - b), [211.2, 444]);
});

test("the same for an unloading that still waits", async () => {
  await press("B003");
  await D1("POST", "/my/unload", far);
  await decide(boss, "B003");
  await boss("POST", "/fleet/trucks/T1/unloaded");
  const { items } = await log();
  assert.deepEqual([items.length, items[0].litres, items[0].types], [1, 216, { wet: 216 }]);
});

test("litres that no dustbin explains are unknown", async () => {
  await collect("B005");
  db.exec("UPDATE trucks SET collectedL = 1000 WHERE id = 'T1'");
  await D1("POST", "/my/unload", depot);
  assert.deepEqual((await log()).items[0].types, { dry: 228, unknown: 772 });
});

test("filters, and the names stay after a truck is renamed or deleted", async () => {
  const add = (plate, name, types, at, by) => db.prepare("INSERT INTO unloads (plate, driverName, site, types, litres, at, confirmedAt, confirmedBy) VALUES (?, ?, 'North', ?, ?, ?, ?, ?)")
    .run(plate, name, JSON.stringify(types), Object.values(types).reduce((a, b) => a + b), new Date(at).toISOString(), by && new Date(at).toISOString(), by);
  add("A", "Asha", { wet: 100, dry: 50 }, "2026-12-01T00:30:00", "gps"); // local time
  add("A", "Ravi", { dry: 70 }, "2026-12-01T23:30:00", "boss");
  add("B", "Ravi", { hazardous: 20 }, "2026-12-02T00:10:00", null);
  const plates = async (query) => { const { items, litres } = await log(query); return [items.map((item) => item.litres), litres]; };
  assert.deepEqual(await plates(""), [[20, 70, 150], 240]);
  assert.deepEqual(await plates("?from=2026-12-01&to=2026-12-01"), [[70, 150], 220]);
  assert.deepEqual(await plates("?from=2026-12-02"), [[20], 20]);
  assert.deepEqual(await plates("?truck=A&driver=Ravi"), [[70], 70]);
  assert.deepEqual(await plates("?type=dry"), [[70, 150], 120]); // only the dry litres are added up
  assert.deepEqual(await plates("?state=waiting"), [[20], 20]);
  assert.deepEqual(await plates("?site=South"), [[], 0]);
  assert.deepEqual((await log()).options, { trucks: ["A", "B"], drivers: ["Asha", "Ravi"], sites: ["North"] });
  for (const query of ["?from=yesterday", "?to=2026-13-45", "?type=paper", "?state=x"]) assert.equal((await boss("GET", `/unloads${query}`)).code, 400);
});
