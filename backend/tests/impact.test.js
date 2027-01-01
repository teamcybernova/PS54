// The impact dashboard: distances, fuel, CO2 and cost from the saved history, and overflow incidents.
import { test, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { db, loginAs, send, stop, PASSWORD } from "./helpers.js";

after(stop);
const boss = await loginAs("boss", "handler");
await boss("PUT", "/fleet/drivers/D1", { username: "asha", password: PASSWORD });
const D1 = await loginAs("asha");
const impact = async (days = 7) => (await boss("GET", `/impact?days=${days}`)).data;
const round = (value) => Math.round(value * 10) / 10;
const noon = (daysAgo, minute = 0) => { const at = new Date(); at.setDate(at.getDate() - daysAgo); at.setHours(12, minute, 0, 0); return at.toISOString(); };
const done = (binId, daysAgo, minute = 0) =>
  db.prepare("INSERT INTO completedStops (binId, location, driverId, completedAt, lat, lng) SELECT id, location, 'D1', ?, latitude, longitude FROM bins WHERE id = ?").run(noon(daysAgo, minute), binId);
const level = (binId, value, at, accepted = 1) => db.prepare("INSERT INTO readings (binId, level, source, accepted, at) VALUES (?, ?, 'sensor', ?, ?)").run(binId, value, accepted, at);

beforeEach(async () => {
  await boss("POST", "/reset");
  db.exec("DELETE FROM readings");
  await boss("PUT", "/settings", { kmPerLitre: 4, fuelPrice: 95, co2PerLitre: 2.68 });
});

test("only the handler sees it", async () => {
  assert.equal((await send("GET", "/impact")).code, 401);
  assert.equal((await D1("GET", "/impact")).code, 403);
});

test("fuel, CO2 and cost follow from the saved kilometres and the three editable values", async () => {
  for (const day of [1, 2, 3]) { done("B001", day); done("B005", day, 5); }
  const first = await impact();
  assert.equal(first.data, "ok");
  assert.equal(first.fixedKm, round(first.fixedKmPerDay * 3));
  assert.equal(first.savedKm, round(first.fixedKm - first.dynamicKm));
  assert.equal(first.savedLitres, round(first.savedKm / 4));
  assert.equal(first.savedCo2, round((first.savedKm / 4) * 2.68));
  assert.equal(first.savedCost, Math.round((first.savedKm / 4) * 95));
  await boss("PUT", "/settings", { kmPerLitre: 5, fuelPrice: 100, co2PerLitre: 3 });
  const second = await impact();
  assert.deepEqual([second.savedKm, second.savedCo2, second.savedCost], [first.savedKm, round((first.savedKm / 5) * 3), Math.round((first.savedKm / 5) * 100)]);
  assert.equal((await boss("PUT", "/settings", { co2PerLitre: -1 })).code, 400);
});

test("the days add up, and each period counts only its own days", async () => {
  done("B001", 0); done("B005", 2); done("B003", 20);
  const week = await impact(7);
  assert.equal(week.perDay.length, 7);
  assert.equal(week.activeDays, 2);
  assert.ok(Math.abs(week.perDay.reduce((sum, day) => sum + day.dynamicKm, 0) - week.dynamicKm) < 0.2);
  assert.equal((await impact(30)).activeDays, 3);
  const today = await impact(1);
  assert.deepEqual([today.activeDays, today.perDay.length, today.hasToday], [1, 1, true]);
  for (const days of [0, 2, 90, "x"]) assert.equal((await boss("GET", `/impact?days=${days}`)).code, 400);
});

test("no history and little history are said", async () => {
  const none = await impact();
  assert.deepEqual([none.data, none.savedKm, none.savedCo2, none.savedCost], ["none", 0, 0, 0]);
  done("B001", 1);
  assert.equal((await impact()).data, "limited");
  assert.equal((await impact()).isSimulated, true);
});

test("an overflow is counted once until the dustbin was emptied, without ignored readings", async () => {
  const at = (minute) => noon(1, minute);
  [80, 96, 100, 94, 97, 5, 99].forEach((value, minute) => level("B001", value, at(minute))); // 94 is not emptied
  level("B002", 40, at(0)); level("B002", 100, at(1), 0); // suspect
  level("B003", 100, noon(20));
  const { overflows, perDay } = await impact(7);
  assert.equal(overflows, 2);
  assert.equal(perDay.at(-2).overflows, 2);
  assert.equal((await impact(30)).overflows, 3);
});
