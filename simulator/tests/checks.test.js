// Do the checks notice a broken rule? Each rule is broken on purpose here, in a small copy of the tables.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Checks } from "../checks.js";

const AT = "2027-01-04T07:00:00.000Z";
function setUp(t) {
  const folder = mkdtempSync(path.join(tmpdir(), "ps54-sim-"));
  const dbFile = path.join(folder, "test.db");
  const db = new DatabaseSync(dbFile);
  db.exec(`CREATE TABLE assignments (binId, driverId); CREATE TABLE settings (name, value); CREATE TABLE decisions (result);
    CREATE TABLE verifications (number INTEGER PRIMARY KEY, binId, driverId, state, baseline, afterReading, actionAt, endedAt);
    CREATE TABLE readings (number INTEGER PRIMARY KEY, binId, level, accepted, source, at);`);
  const clock = { now: Date.parse(AT) };
  const world = { trucks: [{ key: "D1", plate: "SIM-01", litres: 100, capacityL: 2000 }], bins: new Map([["B001", { last: { at: Date.parse(AT) } }]]) };
  const checks = new Checks({ dbFile, clock, world, log() {} });
  t.after(() => { checks.close(); db.close(); rmSync(folder, { recursive: true, force: true }); });
  const verified = (levels, { baseline = 90, accepted = 1, source = "sensor" } = {}) => {
    for (const level of levels) db.prepare("INSERT INTO readings (binId, level, accepted, source, at) VALUES ('B001', ?, ?, ?, ?)").run(level, accepted, source, AT);
    db.prepare("INSERT INTO verifications (binId, driverId, state, baseline, afterReading, actionAt, endedAt) VALUES ('B001', 'D1', 'verified', ?, ?, ?, ?)")
      .run(baseline, db.prepare("SELECT COALESCE(MAX(number), 0) AS n FROM readings").get().n - levels.length, AT, AT);
  };
  const count = () => Object.fromEntries(Object.entries(checks.broken).map(([name, list]) => [name, list.length]));
  return { db, clock, world, checks, verified, count };
}
const fleet = (changes = {}) => ({ routes: { D1: { stops: ["B001"] }, D2: { stops: ["B002"] } }, trucks: [{ id: "T1", plate: "SIM-01", collectedL: 500, capacityL: 2000 }], drivers: [], waiting: [], ...changes });
const FINE = { twoDrivers: 0, overCapacity: 0, noReading: 0 };

test("nothing is wrong", (t) => {
  const { checks, count, verified } = setUp(t);
  verified([3, 4, 5]);
  checks.look(fleet());
  assert.deepEqual(count(), FINE);
  assert.deepEqual([checks.verified, checks.emptied.wrong], [1, 0]);
});

test("a dustbin with two drivers: on two routes, in the table, or checked for somebody else", (t) => {
  const { db, checks } = setUp(t);
  checks.look(fleet({ routes: { D1: { stops: ["B001"] }, D2: { stops: ["B001"] } } }));
  assert.equal(checks.broken.twoDrivers.length, 1);
  db.exec("INSERT INTO assignments VALUES ('B002', 'D1'), ('B002', 'D2'), ('B003', 'D1'); INSERT INTO verifications (binId, driverId, state) VALUES ('B003', 'D2', 'waiting')");
  checks.look(fleet());
  checks.look(fleet()); // the same mistake is told once
  assert.equal(checks.broken.twoDrivers.length, 3);
});

test("a truck that is too full: in the app or really", (t) => {
  const { checks, world } = setUp(t);
  checks.look(fleet({ trucks: [{ id: "T1", plate: "SIM-01", collectedL: 2000.5, capacityL: 2000 }] }));
  assert.equal(checks.broken.overCapacity.length, 1);
  world.trucks[0].litres = 2001;
  checks.look(fleet());
  assert.equal(checks.broken.overCapacity.length, 2);
});

test("verified without a valid reading", (t) => {
  const bad = [[[3, 4]], [[3, 4, 5], { accepted: 0 }], [[3, 4, 5], { source: "manual" }], [[40, 41, 42]], [[3, 4, 5], { baseline: 10 }]];
  for (const [index, args] of bad.entries()) {
    const { checks, verified, count } = setUp(t);
    verified(...args);
    checks.look(fleet());
    assert.deepEqual(count(), { ...FINE, noReading: 1 }, `case ${index}`);
  }
});

test("verified although nobody was there, and dustbins that wait long without a driver", (t) => {
  const { checks, verified, world, clock } = setUp(t);
  world.bins.get("B001").last = null;
  verified([3, 4, 5]);
  const waiting = [{ binId: "B009", reason: "nextTrip" }];
  checks.look(fleet({ waiting }));
  assert.equal(checks.emptied.wrong, 1);
  assert.equal(checks.failed.size, 0);
  clock.now += 10 * 60_000;
  checks.look(fleet({ waiting }));
  checks.look(fleet({ waiting }));
  assert.deepEqual([...checks.failed], [["nextTrip", 1]]);
});
