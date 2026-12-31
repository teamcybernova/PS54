// The savings estimate, the summary of a day, and reports from citizens.
import { test, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { base, db, decide, loginAs, send, stop, PASSWORD } from "./helpers.js";
import { tick } from "../services/watchService.js";
import { distanceKm } from "../../frontend/src/services/collectionOrder.js";

after(stop);
const boss = await loginAs("boss", "handler");
await boss("PUT", "/fleet/drivers/D1", { username: "asha", password: PASSWORD });
const D1 = await loginAs("asha");
const duty = (isOnline) => D1("PUT", "/my/duty", { isOnline });
const report = async (query = "") => (await boss("GET", `/reports${query}`)).data;
const DEPOT = { latitude: 18.984, longitude: 72.843 };
const place = async (id) => { const { latitude, longitude } = (await boss("GET", `/bins/${id}`)).data; return { latitude, longitude }; };
const localDay = (days = 0) => { const day = new Date(Date.now() - days * 86_400_000); return `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`; };

beforeEach(async () => {
  await boss("POST", "/reset");
  await boss("POST", "/fleet/reset");
  await boss("PUT", "/settings", { kmPerLitre: 4, fuelPrice: 95 });
});

// ---- Savings ----

const done = (binId, daysAgo, driverId = "D1", minute = 0) => {
  const at = new Date();
  at.setDate(at.getDate() - daysAgo);
  at.setHours(12, minute, 0, 0);
  db.prepare("INSERT INTO completedStops (binId, location, driverId, completedAt, lat, lng) SELECT id, location, ?, ?, latitude, longitude FROM bins WHERE id = ?").run(driverId, at.toISOString(), binId);
};

test("the driven way is depot, stops, depot for each driver and day; the fixed route visits every dustbin", async () => {
  done("B001", 1); done("B005", 1, "D1", 5); done("B003", 1, "D2"); done("B001", 2);
  const { savings } = await report("?days=7");
  const [a, b, c] = [await place("B001"), await place("B005"), await place("B003")];
  const km = distanceKm(DEPOT, a) + distanceKm(a, b) + distanceKm(b, DEPOT) + 2 * distanceKm(DEPOT, c) + 2 * distanceKm(DEPOT, a);
  assert.equal(savings.dynamicKm, Math.round(km * 10) / 10);
  assert.equal(savings.activeDays, 2);
  assert.equal(savings.fixedKm, Math.round(savings.fixedKmPerDay * 2 * 10) / 10);
  assert.equal(savings.savedKm, Math.round((savings.fixedKm - savings.dynamicKm) * 10) / 10);
  assert.equal(savings.savedLitres, Math.round((savings.savedKm / 4) * 10) / 10);
  assert.equal(savings.savedCost, Math.round((savings.savedKm / 4) * 95));
  assert.equal(savings.isRoad, false);
});

test("mileage and price change the result, days outside the period do not", async () => {
  done("B001", 1); done("B001", 20);
  const before = (await report("?days=7")).savings;
  assert.equal(before.activeDays, 1);
  assert.equal((await report("?days=30")).savings.activeDays, 2);
  await boss("PUT", "/settings", { kmPerLitre: 8, fuelPrice: 100 });
  const { savings } = await report("?days=7");
  assert.equal(savings.savedCost, Math.round((before.savedKm / 8) * 100));
  assert.equal((await boss("PUT", "/settings", { kmPerLitre: 0 })).code, 400);
});

test("a trip to the depot in between is counted", async () => {
  done("B001", 0, "D1", 0); done("B005", 0, "D1", 10);
  const before = (await report()).savings.dynamicKm;
  const noon = new Date(); noon.setHours(12, 5, 0, 0);
  db.prepare("INSERT INTO decisions (at, driverId, result, actor) VALUES (?, 'D1', 'unloaded', 'gps')").run(noon.toISOString());
  assert.ok((await report()).savings.dynamicKm > before);
});

test("nothing collected: no numbers are invented", async () => {
  const { savings } = await report();
  assert.deepEqual([savings.activeDays, savings.dynamicKm, savings.fixedKm, savings.savedKm], [0, 0, 0, 0]);
  assert.equal((await boss("GET", "/reports?days=0")).code, 400);
  assert.equal((await boss("GET", "/reports?date=2026-13-40")).code, 400);
});

// ---- The day ----

test("collected, partial, rejected and missed", async () => {
  await duty(true);
  for (const id of ["B003", "B004", "B005", "B011"]) await D1("POST", `/my/stops/${id}/collect`, {});
  await decide(boss, "B003");
  await decide(boss, "B004", false);
  db.exec("UPDATE verifications SET state = 'waiting', reason = NULL WHERE binId = 'B011'");
  await boss("POST", "/bins/B011/simulate-empty", { level: 25 });
  for (let i = 0; i < 3; i++) db.prepare("INSERT INTO readings (binId, level, source, at) VALUES ('B011', 25, 'simulated', ?)").run(new Date().toISOString());
  tick();
  await decide(boss, "B011"); // partly, and then approved: still only partial
  db.prepare("UPDATE bins SET highSince = ? WHERE id IN ('B003', 'B014')").run(new Date(Date.now() - 3 * 3_600_000).toISOString());
  db.exec("UPDATE bins SET priority = 'High' WHERE id = 'B014'");
  tick();
  tick(); // noticed once
  const { day } = await report();
  assert.equal(day.date, localDay());
  assert.deepEqual([day.collected, day.partial, day.rejected, day.missed].map((list) => list.map((item) => item.binId)), [["B003"], ["B011"], ["B004"], ["B014"]]);
  assert.equal((await report(`?date=${localDay(1)}`)).day.collected.length, 0);
});

test("overdue but collected later the same day is not missed", async () => {
  db.prepare("UPDATE bins SET highSince = ? WHERE id = 'B005'").run(new Date(Date.now() - 3 * 3_600_000).toISOString());
  tick();
  assert.deepEqual((await report()).day.missed.map((item) => item.binId), ["B005"]);
  await duty(true);
  await D1("POST", "/my/stops/B005/collect", {});
  await decide(boss, "B005");
  assert.deepEqual((await report()).day.missed, []);
});

test("a stop that the handler marks as collected for the driver counts", async () => {
  await duty(true);
  await boss("PATCH", "/bins/B005/status", { status: "Collected", emptyBin: true });
  assert.deepEqual((await report()).day.collected.map((item) => item.binId), ["B005"]);
});

// ---- Citizens ----

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(300, 7)]).toString("base64");
const citizen = (address, id, body) => send("POST", `/public/bins/${id}/reports`, { body, headers: { "X-Forwarded-For": address } });
const reports = async () => (await boss("GET", "/reviews")).data.reports;

test("the page of a QR code shows only the name of the place", async () => {
  const { code, data } = await send("GET", "/public/bins/b003");
  assert.deepEqual([code, data], [200, { id: "B003", location: "Crawford Market" }]);
  assert.equal((await send("GET", "/public/bins/B999")).code, 404);
});

test("a report without a login reaches the handler, with its photo", async () => {
  const made = await citizen("10.0.0.1", "B001", { kind: "damage", photo: JPEG });
  assert.deepEqual([made.code, made.data], [201, { message: "Thank you. The report was sent." }]);
  const [item] = await reports();
  assert.deepEqual([item.binId, item.kind, item.count, item.photoId > 0], ["B001", "damage", 1, true]);
  await boss("POST", `/citizen-reports/${item.number}`, { decision: "done" });
  assert.deepEqual(await reports(), []);
});

test("overflow: the handler can send it to the drivers", async () => {
  await duty(true);
  await citizen("10.0.0.2", "B001", { kind: "overflow" });
  const [item] = await reports();
  await boss("POST", `/citizen-reports/${item.number}`, { decision: "collect" });
  assert.equal((await boss("GET", "/bins/B001")).data.status, "Collection Required");
  assert.ok((await boss("GET", "/fleet")).data.routes.D1.stops.includes("B001"));
  assert.equal((await boss("POST", `/citizen-reports/${item.number}`, { decision: "done" })).data.code, "alreadyDecided");
});

test("the same thing reported by several people is one entry", async () => {
  await citizen("10.0.1.1", "B001", { kind: "overflow" });
  await citizen("10.0.1.2", "B001", { kind: "overflow", photo: JPEG });
  await citizen("10.0.1.3", "B001", { kind: "damage" });
  const list = await reports();
  assert.deepEqual(list.map(({ kind, count }) => [kind, count]).toSorted(), [["damage", 1], ["overflow", 2]]);
  assert.ok(list.find((item) => item.kind === "overflow").photoId); // the first photo is kept
});

test("spam: limits for one person and for one dustbin, and wrong input", async () => {
  const codes = [];
  for (let i = 0; i < 7; i++) codes.push((await citizen("10.0.2.1", "B002", { kind: "overflow" })).code);
  assert.deepEqual(codes, [201, 201, 201, 201, 201, 429, 429]);
  const many = [];
  for (let i = 0; i < 22; i++) many.push((await citizen(`10.0.3.${i}`, "B006", { kind: "damage" })).code);
  assert.deepEqual([many.filter((code) => code === 201).length, many.at(-1)], [20, 429]);
  assert.equal((await citizen("10.0.4.1", "B007", { kind: "party" })).code, 400);
  assert.equal((await citizen("10.0.4.2", "B007", { kind: "damage", photo: Buffer.from("<svg>").toString("base64") })).data.code, "badPhoto");
  assert.equal((await citizen("10.0.4.3", "B007", { kind: "damage", website: "http://spam" })).code, 201); // a robot filled the hidden box
  assert.equal((await reports()).some((item) => item.binId === "B007"), false);
  const huge = await fetch(`${base}/public/bins/B007/reports`, { method: "POST", headers: { "Content-Type": "application/json", "X-Forwarded-For": "10.0.4.4" }, body: JSON.stringify({ kind: "damage", photo: "A".repeat(2_000_000) }) });
  assert.equal(huge.status, 413);
});
