// The parts that need no backend: clock, chances, options and the invented world.
import { test } from "node:test";
import assert from "node:assert/strict";
import { SimClock } from "../clock.js";
import { makeRounds, runFixedRoute } from "../fixedRoute.js";
import { CHANCES, NUMBERS, readOptions } from "../options.js";
import { createRandom } from "../random.js";
import { HOUR, LEVELS, MINUTE, World } from "../world.js";

process.env.NODE_TEST_CONTEXT ??= "child"; // so config.js does not read backend/.env
const config = await import("../../backend/config.js");

const START = Date.parse("2027-01-04T06:00");
const chances = Object.fromEntries(Object.entries(CHANCES).map(([name, { value }]) => [name, value]));
const makeWorld = (changes = {}) => new World({ random: createRandom("test"), startAt: START, hours: 8, bins: 40, drivers: 3, chances, depot: config.DEPOT, ...changes });

test("the clock: jobs in the order of their time, and it stands still while one works", async () => {
  const clock = new SimClock({ startAt: 1000, speed: Infinity });
  const seen = [];
  clock.after(300, () => seen.push(["late", clock.now]));
  clock.every(100, async () => { const before = clock.now; await new Promise(setImmediate); seen.push(["tick", clock.now]); assert.equal(clock.now, before); });
  const cancelled = clock.after(50, () => seen.push("never"));
  clock.cancel(cancelled);
  await clock.run(1350);
  assert.deepEqual(seen, [["tick", 1100], ["tick", 1200], ["late", 1300], ["tick", 1300]]);
  assert.equal(clock.now, 1350);
});

test("the clock takes the place of Date and the timers, and gives them back", async () => {
  const before = [globalThis.Date, globalThis.setTimeout, globalThis.setInterval];
  const clock = new SimClock({ startAt: START, speed: Infinity });
  const seen = [];
  clock.install();
  try {
    assert.equal(Date.now(), START);
    assert.equal(new Date().getTime(), START);
    assert.equal(new Date(5).getTime(), 5);
    assert.ok(new Date() instanceof Date);
    assert.equal(Date.parse("1970-01-01T00:00:01Z"), 1000);
    setTimeout((text) => seen.push([text, Date.now() - START]), 60_000, "once");
    const timer = setInterval(() => { seen.push(["again", Date.now() - START]); if (seen.length >= 3) clearInterval(timer); }, 3 * 60_000);
    clearTimeout(setTimeout(() => seen.push("never"), 10));
    await clock.run(START + HOUR);
  } finally {
    clock.uninstall();
  }
  assert.deepEqual(seen, [["once", 60_000], ["again", 180_000], ["again", 360_000]]);
  assert.deepEqual([globalThis.Date, globalThis.setTimeout, globalThis.setInterval], before);
});

test("speed, pause and another speed while it runs", async () => {
  const clock = new SimClock({ startAt: 0, speed: 100 });
  clock.every(1000, () => {});
  const start = performance.now();
  const end = clock.run(60_000);
  await new Promise((resolve) => setTimeout(resolve, 150));
  clock.pause();
  await new Promise((resolve) => setTimeout(resolve, 50));
  const at = clock.now;
  assert.ok(at >= 5000 && at <= 25_000, `${at}`); // about 15 seconds
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.equal(clock.now, at); // stands still
  clock.resume();
  clock.setSpeed(Infinity);
  await end;
  assert.equal(clock.now, 60_000);
  assert.ok(performance.now() - start < 1500);
});

test("a seed repeats everything, another seed does not", () => {
  const show = (seed) => { const world = makeWorld({ random: createRandom(seed) }); for (let m = 1; m <= 240; m++) world.advance(START + m * MINUTE); return JSON.stringify([...world.bins.values()].map((bin) => [bin.id, bin.latitude, bin.litres]).concat(world.trucks.map((truck) => truck.breakdowns))); };
  assert.equal(show("a"), show("a"));
  assert.notEqual(show("a"), show("b"));
});

test("dustbins fill at different rates, faster in some areas and hours", () => {
  const world = makeWorld({ bins: 100 });
  const rate = (kind, from) => { // litres in one hour, all dustbins of this kind
    const later = makeWorld({ bins: 100, startAt: Date.parse(`2027-01-04T${from}:00`) });
    const mine = [...later.bins.values()].filter((bin) => bin.kind === kind);
    mine.forEach((bin) => { bin.sizeL = 1e6; }); // never full
    const before = mine.reduce((sum, bin) => sum + bin.litres, 0);
    for (let m = 1; m <= 60; m++) later.advance(later.startAt + m * MINUTE);
    return (mine.reduce((sum, bin) => sum + bin.litres, 0) - before) / mine.length;
  };
  assert.ok(rate("market", "18:00") > 1.5 * rate("market", "14:00"));
  assert.ok(rate("offices", "13:00") > 1.3 * rate("offices", "08:00"));
  assert.ok(rate("market", "14:00") > 1.5 * rate("homes", "14:00"));
  assert.ok(new Set([...world.bins.values()].map((bin) => bin.litresPerHour)).size > 95);
});

test("the levels are those of the app", () => {
  assert.deepEqual(LEVELS, { NEEDS_AT: config.COLLECTION_REQUIRED_AT, OVER_AT: config.OVERFLOW_AT, OVER_ENDS: config.OVERFLOW_ENDS_BELOW });
});

test("a truck never takes more than it can hold", () => {
  const world = makeWorld({ chances: { ...chances, partial: 0 } });
  const [truck] = world.trucks;
  for (const bin of world.bins.values()) { bin.litres = bin.sizeL; world.pickUp(truck, bin); assert.ok(truck.litres <= truck.capacityL); }
  const full = [...world.bins.values()].filter((bin) => bin.pickups === 0);
  assert.ok(full.length > 0 && full.every((bin) => bin.litres === bin.sizeL)); // what did not fit stays where it is
});

test("overflows and waiting are counted once", () => {
  const world = makeWorld({ bins: 1, chances: { ...chances, partial: 0 } });
  const [bin] = world.bins.values();
  bin.litres = bin.sizeL * 0.9;
  bin.litresPerHour = 40;
  for (let m = 1; m <= 180; m++) world.advance(START + m * MINUTE);
  assert.equal(world.overflows.length, 1);
  assert.ok(world.spilledL > 0 && world.level(bin) === 100);
  assert.ok(world.pickUp(world.trucks[0], bin));
  assert.ok(Math.abs(world.waits[0] - 179) <= 1);
  assert.equal(world.results().stillWaiting, 0);
});

test("the fixed route visits every dustbin once, with the right truck", () => {
  const world = makeWorld({ bins: 100, drivers: 5 });
  const rounds = makeRounds(world);
  const all = [...rounds.values()].flat().map((bin) => bin.id);
  assert.deepEqual([...all].sort(), [...world.bins.keys()].sort());
  for (const [truck, bins] of rounds) assert.ok(bins.every((bin) => truck.accepts.includes(bin.wasteType)) && bins.length >= 15);
  const quiet = Object.fromEntries(Object.keys(chances).map((name) => [name, 0]));
  const result = runFixedRoute(makeWorld({ bins: 30, drivers: 3, chances: quiet }));
  assert.deepEqual([result.collected, result.skipped], [30, 0]);
  assert.ok(result.trucks.every((item) => item.leftL === 0 && item.fillMax <= 90.1));
});

test("options: the defaults, max speed, and clear refusals", () => {
  const defaults = readOptions([]);
  assert.deepEqual([defaults.hours, defaults.speed, defaults.drivers, defaults.bins, defaults.hasPage], [NUMBERS.hours.value, 60, 5, 100, true]);
  assert.equal(readOptions(["--speed", "max"]).speed, Infinity);
  assert.equal(readOptions(["--seed", "x", "--breakdown", "0"]).chances.breakdown, 0);
  for (const args of [["--hours", "0"], ["--drivers", "2.5"], ["--bins", "x"], ["--breakdown", "1.5"], ["--port", "5000"], ["--page-port", "5173"], ["--start", "soon"], ["--unknown", "1"], ["--hours", ""]]) {
    assert.throws(() => readOptions(args), Error, args.join(" "));
  }
});
