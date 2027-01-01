// "Undo" after a driver marked a stop as collected.
import { test, after, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";
import { db, decide, loginAs, send, stop, PASSWORD } from "./helpers.js";

after(stop);
const boss = await loginAs("boss", "handler");
const drivers = {};
for (const id of ["D1", "D2"]) {
  await boss("PUT", `/fleet/drivers/${id}`, { username: `driver-${id}`, password: PASSWORD });
  drivers[id] = await loginAs(`driver-${id}`);
}
const { D1, D2 } = drivers;
beforeEach(() => boss("POST", "/reset"));

const duty = (driver, isOnline) => driver("PUT", "/my/duty", { isOnline, ...(!isOnline && { type: "shiftEnded" }) });
const collect = (driver, id, body = {}) => driver("POST", `/my/stops/${id}/collect`, body);
const undo = (driver, id) => driver("POST", `/my/stops/${id}/undo`);
const route = async (driver) => (await driver("GET", "/my/route")).data;
const row = (sql, ...values) => ({ ...db.prepare(sql).get(...values) });

// Everything that collecting changes, except the time of the last change.
const everything = () => JSON.stringify([
  db.prepare("SELECT id, fillPercentage, priority, status FROM bins ORDER BY id").all(),
  db.prepare("SELECT * FROM assignments ORDER BY driverId, position").all(),
  db.prepare("SELECT id, lat, lng, area, lastSeenAt FROM drivers ORDER BY id").all(),
  db.prepare("SELECT * FROM collections").all(),
  db.prepare("SELECT * FROM completedStops").all(),
  db.prepare("SELECT * FROM verifications WHERE state IN ('waiting', 'review', 'partly')").all(),
]);

test("undo puts back the status, the lock, the order, the position and the history", async () => {
  await duty(D1, true);
  const { stops } = await route(D1);
  for (const { id } of [stops[0], stops[2], stops.at(-1)]) { // first, middle and last place
    const before = everything();
    const { code, data } = await collect(D1, id);
    assert.deepEqual([code, data.undoSeconds], [200, 10]);
    assert.notEqual(everything(), before);
    assert.equal((await undo(D1, id)).code, 200);
    assert.equal(everything(), before);
  }
});

test("while it is collected and after undo, another driver online never gets the dustbin", async () => {
  await duty(D1, true);
  const [first] = (await route(D1)).stops;
  await duty(D2, true);
  await collect(D1, first.id);
  await undo(D1, first.id);
  assert.equal((await route(D1)).stops[0].id, first.id);
  assert.deepEqual((await route(D2)).stops, []);
});

test("undo works once, also when it is pressed twice at the same time", async () => {
  await duty(D1, true);
  await collect(D1, "B005");
  const codes = (await Promise.all([undo(D1, "B005"), undo(D1, "B005")])).map((res) => res.code).sort();
  assert.deepEqual(codes, [200, 409]);
  assert.equal(row("SELECT COUNT(*) AS n FROM assignments WHERE binId = 'B005'").n, 1);
});

test("only the driver who collected it can undo it", async () => {
  await duty(D1, true);
  await collect(D1, "B005");
  assert.equal((await undo(D2, "B005")).code, 409);
  assert.equal((await boss("POST", "/my/stops/B005/undo")).code, 403);
  assert.equal((await send("POST", "/my/stops/B005/undo")).code, 401);
  assert.equal((await undo(D1, "B005")).code, 200);
  assert.equal((await undo(D1, "B999")).code, 409);
});

test("undo is refused when the time is over", async () => {
  await duty(D1, true);
  mock.timers.enable({ apis: ["Date"], now: Date.now() });
  try {
    await collect(D1, "B005");
    mock.timers.tick(31_000);
    const { code, data } = await undo(D1, "B005");
    assert.deepEqual([code, data.code], [409, "undoTooLate"]);
  } finally {
    mock.timers.reset();
  }
});

test("undo never takes a dustbin from another driver or repeats after a reset", async () => {
  await duty(D1, true);
  await collect(D1, "B005");
  await decide(boss, "B005");
  await boss("PATCH", "/bins/B005/fill", { fillPercentage: 95 }); // full again, so somebody gets it
  await duty(D2, true);
  await boss("PUT", "/fleet/stops/B005", { driverId: "D2" });
  assert.equal((await undo(D1, "B005")).code, 409);
  assert.equal(row("SELECT driverId FROM assignments WHERE binId = 'B005'").driverId, "D2");

  await boss("POST", "/reset");
  await duty(D1, true);
  await collect(D1, "B005");
  await boss("POST", "/reset");
  const before = everything();
  assert.equal((await undo(D1, "B005")).code, 409);
  assert.equal(everything(), before);
});

test("undo is refused once somebody decided", async () => {
  await duty(D1, true);
  for (const approve of [true, false]) {
    await collect(D1, "B004");
    await decide(boss, "B004", approve);
    const before = everything();
    assert.equal((await undo(D1, "B004")).data.code, "undoTooLate");
    assert.equal(everything(), before);
    await boss("PUT", "/bins/B004", { status: "Collection Required" });
    await boss("PUT", "/fleet/stops/B004", { driverId: "D1" });
  }
});

test("undo of a collection from far away: nothing is left for the handler", async () => {
  await duty(D1, true);
  await collect(D1, "B004", { latitude: 19.2, longitude: 72.85, confirmed: true });
  assert.equal((await boss("GET", "/reviews")).data.verifications.length, 1);
  assert.equal((await undo(D1, "B004")).data.status, "Collection Required");
  assert.equal((await boss("GET", "/reviews")).data.verifications.length, 0);
});

test("the handler sees how many were collected today", async () => {
  db.exec("INSERT INTO collections (binId, location, fillPercentage, collectedAt) VALUES ('B001', 'X', 80, '2020-01-01T00:00:00.000Z')");
  await duty(D1, true);
  await collect(D1, "B005");
  assert.equal((await boss("GET", "/collections")).data.collectedToday, 0); // not before it is checked
  await decide(boss, "B005");
  const { data } = await boss("GET", "/collections");
  assert.deepEqual([data.totalCollections, data.collectedToday], [2, 1]);
});
