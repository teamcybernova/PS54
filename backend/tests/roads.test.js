// Road routes from an OSRM server (a small fake one here), the cache, and straight lines when it fails.
import { test, after, mock } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";

let mode = "ok";
const calls = [];
const osrm = http.createServer((req, res) => {
  calls.push(req.url);
  if (mode === "down") return req.socket.destroy();
  if (mode === "broken") return res.writeHead(500).end("oops");
  if (mode === "noRoute") return res.end(JSON.stringify({ code: "NoRoute" }));
  const points = req.url.split("/driving/")[1].split("?")[0].split(";").map((pair) => pair.split(",").map(Number));
  res.end(JSON.stringify(req.url.startsWith("/table/")
    ? { code: "Ok", distances: points.map((a, i) => points.map((b, j) => (i === j ? 0 : 7000))), durations: points.map((a, i) => points.map((b, j) => (i === j ? 0 : 900))) }
    : { code: "Ok", routes: [{ distance: 12345, duration: 1800, geometry: { coordinates: [points[0], [72.9, 19.05], points.at(-1)] } }] }));
});
await new Promise((done) => osrm.listen(0, done));
process.env.OSRM_URL = `http://127.0.0.1:${osrm.address().port}`;
process.env.OSRM_GAP_MS = "0";
const { db, loginAs, send, stop, PASSWORD } = await import("./helpers.js");
const roads = await import("../services/roadService.js");
after(() => { stop(); osrm.close(); });

const boss = await loginAs("boss", "handler");
await boss("PUT", "/fleet/drivers/D1", { username: "asha", password: PASSWORD });
const asha = await loginAs("asha");
const A = { latitude: 18.984, longitude: 72.843 }, B = { latitude: 19.0186, longitude: 72.8446 }, C = { latitude: 18.95, longitude: 72.83 };
const route = async (points, who = asha) => (await who("POST", "/roads", { points })).data;

test("a road route has its line, km and minutes, and is asked for only once", async () => {
  const first = await route([A, B]);
  assert.deepEqual([first.isRoad, first.km, first.minutes], [true, 12.3, 30]);
  assert.deepEqual(first.line, [[18.984, 72.843], [19.05, 72.9], [19.0186, 72.8446]]); // latitude first, as Leaflet wants
  const before = calls.length;
  assert.deepEqual(await route([A, B], boss), first);
  await Promise.all([route([A, C]), route([A, C]), route([A, C])]); // at the same time: one question
  assert.equal(calls.length, before + 1);
});

test("if it fails, straight lines are used and the answer says so; then it waits a minute", async (context) => {
  mock.timers.enable({ apis: ["Date"], now: Date.now() });
  context.after(() => { mock.timers.reset(); mode = "ok"; });
  for (const broken of ["down", "broken", "noRoute"]) {
    mode = broken;
    const answer = await route([B, C]);
    assert.deepEqual([answer.isRoad, answer.line], [false, [[19.0186, 72.8446], [18.95, 72.83]]], broken);
    assert.equal(answer.km, 7.8);
    assert.ok(answer.minutes > 0);
    const before = calls.length;
    await route([B, A]);
    assert.equal(calls.length, broken === "noRoute" ? before + 1 : before, broken); // a dead server is not asked again at once
    mock.timers.tick(61_000);
  }
  mode = "ok";
  assert.equal((await route([B, C])).isRoad, true);
});

test("distances between dustbins come from the cache, or are estimated", async (context) => {
  // The test before moved the clock forward, so its pause would still last.
  mock.timers.enable({ apis: ["Date"], now: Date.now() + 600_000 });
  context.after(() => mock.timers.reset());
  db.exec("DELETE FROM roadLegs");
  const guess = roads.travel(A, B);
  assert.deepEqual([guess.isRoad, guess.km.toFixed(1)], [false, "3.9"]);
  await roads.loadLegs();
  const [bin] = db.prepare("SELECT latitude, longitude FROM bins").all();
  assert.deepEqual({ ...roads.travel(A, bin) }, { km: 7, minutes: 15, isRoad: true });
  const before = calls.length;
  await roads.loadLegs(); // everything is known
  assert.equal(calls.length, before);
  await boss("POST", "/bins", { location: "New", latitude: 19.01, longitude: 72.85, fillPercentage: 5 });
  await roads.loadLegs();
  assert.equal(roads.travel(A, { latitude: 19.01, longitude: 72.85 }).isRoad, true);
});

test("only people who are logged in, and only sensible points", async () => {
  assert.equal((await send("POST", "/roads", { body: { points: [A, B] } })).code, 401);
  for (const points of [undefined, [], [A], [A, { latitude: 91, longitude: 0 }], [A, { latitude: "19", longitude: 72 }], Array(80).fill(A)]) {
    assert.equal((await asha("POST", "/roads", { points })).code, 400);
  }
});
