// Demo mode: the story, and that nothing real changes.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { db, loginAs, PASSWORD, send, stop } from "./helpers.js";
import { buildDemo } from "../services/demoService.js";

after(stop);
const boss = await loginAs("boss", "handler");
await boss("PUT", "/fleet/drivers/D1", { username: "asha", password: PASSWORD });
const D1 = await loginAs("asha");

test("the story: fills, assigned, collected, verified, dashboard", () => {
  const { frames } = buildDemo();
  assert.deepEqual([...new Set(frames.map((frame) => frame.step))], ["fill", "assign", "collect", "verify", "done"]);
  const [first, last] = [frames[0], frames.at(-1)];
  const at = (step, place) => frames.filter((frame) => frame.step === step).at(place);
  const bin = (frame) => frame.bins.find((item) => item.id === frame.focus);
  assert.deepEqual([bin(first).status, bin(at("fill", -1)).status, bin(at("collect", -1)).status, bin(last).status], ["Pending", "Collection Required", "Verifying", "Collected"]);
  assert.deepEqual([at("fill", -1).stats.waiting, at("fill", -1).stats.high, last.stats.waiting, last.stats.high, last.stats.collected], [1, 1, 0, 0, 1]);
  const { driverId } = at("assign", 0).route;
  const driver = at("assign", 0).drivers.find((item) => item.id === driverId);
  assert.ok(driver.accepts.includes(bin(first).wasteType)); // the other driver is not allowed to take it
  assert.deepEqual(at("verify", -1).result.state, "verified");
  assert.equal(at("verify", 0).result, null); // not before three readings
  assert.ok(frames.every((frame) => frame.ms > 0));
});

test("only the handler can open it", async () => {
  assert.equal((await send("GET", "/demo")).code, 401);
  assert.equal((await D1("GET", "/demo")).code, 403);
  assert.equal((await boss("GET", "/demo")).data.frames.length, buildDemo().frames.length);
  assert.equal((await boss("POST", "/demo", { binId: "B001" })).code, 404);
});

test("the demo changes no record, sends no SMS and touches no sensor", async () => {
  await boss("PUT", "/settings", { handlerPhones: "+919800000009" });
  await boss("PUT", "/fleet/drivers/D1", { phone: "+919800000001" });
  await boss("PUT", "/bins/B001/sensor", { emptyCm: 100, fullCm: 10 });
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all().map((row) => row.name);
  const everything = () => JSON.stringify(tables.map((name) => [name, db.prepare(`SELECT * FROM ${name}`).all()]));
  const before = everything();
  const changes = () => db.prepare("SELECT total_changes() AS n").get().n;
  const count = changes();
  for (let i = 0; i < 3; i++) await boss("GET", "/demo");
  assert.equal(changes(), count); // not one row was written
  assert.equal(everything(), before);
});

test("its dustbins and drivers do not exist in the real data", async () => {
  const [{ bins, drivers }] = buildDemo().frames;
  const real = new Set([...db.prepare("SELECT id FROM bins").all(), ...db.prepare("SELECT id FROM drivers").all()].map((row) => row.id));
  for (const { id } of [...bins, ...drivers]) assert.ok(id.startsWith("DEMO-") && !real.has(id));
});

test("its code cannot reach the database, the SMS or the settings", () => {
  const seen = new Set();
  const follow = (file) => {
    if (seen.has(file.href)) return;
    seen.add(file.href);
    for (const [, path] of fs.readFileSync(file, "utf8").matchAll(/(?:from|import)\s*\(?\s*"(\.[^"]+)"/g)) follow(new URL(path, file));
  };
  follow(new URL("../services/demoService.js", import.meta.url));
  assert.ok(seen.size > 3);
  assert.deepEqual([...seen].filter((name) => /database|sms|sensorService|deviceService|settingsService/i.test(name)), []);
});
