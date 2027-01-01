// When will a dustbin be full? Worked out from the reading history.
import { test, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { db, loginAs, stop } from "./helpers.js";
const { measureRises, predictLevel, speedOf } = await import("../services/predictionService.js");

after(stop);
const boss = await loginAs("boss", "handler");
const MINUTE = 60_000;
const now = Date.now();
const bin = async (id = "B008") => (await boss("GET", `/bins/${id}`)).data;

// levels: one every `step` minutes, the last one now.
function readings(levels, { step = 10, source = "simulated", id = "B008", accepted = 1 } = {}) {
  levels.forEach((level, i) => {
    const at = new Date(now - (levels.length - 1 - i) * step * MINUTE).toISOString();
    db.prepare("INSERT INTO readings (binId, level, source, accepted, at) VALUES (?, ?, ?, ?, ?)").run(id, level, source, accepted, at);
  });
  db.prepare("UPDATE bins SET fillPercentage = ? WHERE id = ?").run(levels.at(-1), id);
}
const minutesLeft = (time) => Math.round((Date.parse(time) - Date.now()) / MINUTE);
beforeEach(async () => { await boss("POST", "/reset"); db.exec("DELETE FROM readings"); });

test("a steady rise", async () => {
  readings([10, 15, 20, 25, 30, 40]); // 30 points in 50 minutes
  const { fullAt, fillPerHour } = await bin();
  assert.equal(fillPerHour, 36);
  assert.equal(minutesLeft(fullAt), 100);
});

test("a pickup is not counted as falling waste", async () => {
  readings([70, 80, 90, 5, 15, 25, 35]); // 10 points every 10 minutes, also across the pickup
  const { fullAt, fillPerHour } = await bin();
  assert.equal(fillPerHour, 60);
  assert.equal(minutesLeft(fullAt), 65);
});

test("small ups and downs of a real sensor cancel out", async () => {
  readings([50, 52, 51, 53, 52, 54]);
  assert.equal((await bin()).fillPerHour, 4.8);
});

test("not enough data: too few, too short, or not rising", async () => {
  assert.equal((await bin()).fullAt, null);
  readings([10, 20, 30, 40]);
  assert.equal((await bin()).fullAt, null);
  db.exec("DELETE FROM readings");
  readings([10, 11, 12, 13, 14, 15], { step: 1 });
  assert.equal((await bin()).fullAt, null);
  db.exec("DELETE FROM readings");
  readings([40, 40, 40, 40, 40, 40]);
  assert.equal((await bin()).fullAt, null);
});

test("typed levels, demo waste, ignored readings and full time do not change the speed", async () => {
  readings([10, 20, 30, 40, 50, 60]);
  readings([95], { source: "manual" });
  readings([99], { source: "demo" });
  readings([3], { accepted: 0 });
  assert.equal((await bin()).fillPerHour, 60);
  db.exec("DELETE FROM readings");
  readings([60, 80, 100, 100, 100, 100, 100]); // full is full: the last 40 minutes say nothing
  db.exec("UPDATE bins SET fillPercentage = 50 WHERE id = 'B008'");
  assert.equal((await bin()).fullAt, null);
});

test("a full dustbin is full now", async () => {
  readings([50, 60, 70, 80, 90, 100]);
  assert.ok(minutesLeft((await bin()).fullAt) <= 0);
});

test("the level at arrival is never more than 100, and stays the same without a prediction", async () => {
  readings([10, 20, 30, 40, 50, 60]);
  assert.equal(predictLevel(await bin(), 15), 75);
  assert.equal(predictLevel(await bin(), 500), 100);
  assert.equal(predictLevel(await bin("B001"), 500), 25);
});

// The speed is kept and worked out again only now and then. It must stay close to what the whole history says.
test("a long history: nearly the same as counting everything again, and a new dustbin with an old name starts anew", async () => {
  const all = () => { const row = measureRises(new Date(Date.now() - 24 * 60 * MINUTE).toISOString()).find(({ binId }) => binId === "B008"); return row.rise / row.minutes; };
  const add = db.prepare("INSERT INTO readings (binId, level, source, at) VALUES ('B008', ?, 'simulated', ?)");
  for (let i = 0; i < 600; i++) {
    add.run((i * (i < 300 ? 1 : 3)) % 90, new Date(now - (600 - i) * MINUTE).toISOString());
    if (i > 20 && i % 7 === 0) assert.ok(Math.abs(speedOf("B008") - all()) <= 0.12 * all(), `after ${i}`);
  }
  db.exec("DELETE FROM readings");
  readings([10, 15, 20, 25, 30, 40]);
  assert.equal(Math.round(speedOf("B008") * 60), 36);
  db.exec("DELETE FROM readings");
  assert.equal(speedOf("B008"), undefined);
});