// The time between sensor updates, which the handler can change. The clock is simulated.
import { test, after, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";
import { db, loginAs, stop, PASSWORD } from "./helpers.js";
const { startSensors, stopSensors, getSensorMinutes, setSensorMinutes, msToNextUpdate } = await import("../services/sensorService.js");

const MINUTE = 60_000;
const boss = await loginAs("boss", "handler");
await boss("PUT", "/fleet/drivers/D1", { username: "asha", password: PASSWORD });
const asha = await loginAs("asha");
after(stop);

// Counts updates by looking at the bins: every update changes at least one of 15 levels.
const levels = () => JSON.stringify(db.prepare("SELECT fillPercentage FROM bins ORDER BY id").all());
function updatesDuring(minutes) {
  let count = 0;
  for (let i = 0; i < minutes; i++) {
    db.exec("UPDATE bins SET fillPercentage = 10, status = 'Pending', priority = 'Low'");
    const before = levels();
    mock.timers.tick(MINUTE);
    if (levels() !== before) count += 1;
  }
  return count;
}

beforeEach((context) => {
  mock.timers.enable({ apis: ["setInterval", "Date"], now: Date.now() });
  db.exec("DELETE FROM settings");
  context.after(() => { stopSensors(); mock.timers.reset(); });
});

test("3 minutes until the handler changes it", () => {
  startSensors();
  assert.equal(getSensorMinutes(), 3);
  assert.equal(msToNextUpdate(), 3 * MINUTE);
  assert.equal(updatesDuring(9), 3);
});

test("a new time is saved and starts counting at once", async () => {
  startSensors();
  mock.timers.tick(2 * MINUTE);
  const { code, data } = await boss("PUT", "/settings", { sensorMinutes: 5 });
  assert.equal(code, 200);
  assert.deepEqual([data.sensorMinutes, data.msToNextUpdate], [5, 5 * MINUTE]);
  assert.equal(updatesDuring(4), 0); // the old 3-minute timer is gone
  assert.equal(updatesDuring(1), 1);
  assert.equal(updatesDuring(10), 2); // and it keeps its rhythm

  // The database keeps it: this is what happens when the backend starts again.
  stopSensors();
  assert.equal(msToNextUpdate(), null);
  startSensors();
  assert.equal(msToNextUpdate(), 5 * MINUTE);
});

test("the handler and the driver get the same countdown", async () => {
  startSensors();
  await boss("PUT", "/settings", { sensorMinutes: 60 });
  mock.timers.tick(10 * MINUTE + 1234);
  const left = 50 * MINUTE - 1234;
  assert.equal((await boss("GET", "/settings")).data.msToNextUpdate, left);
  assert.equal((await asha("GET", "/my/route")).data.msToNextUpdate, left);
});

test("only whole numbers from 1 to 60, and only from the handler", async () => {
  startSensors();
  mock.timers.tick(MINUTE);
  for (const bad of [0, 61, -3, 2.5, "5", null, undefined, true, [5]]) {
    const { code, data } = await boss("PUT", "/settings", { sensorMinutes: bad });
    assert.deepEqual([code, data.code], [400, "badMinutes"], String(bad));
  }
  assert.equal((await asha("PUT", "/settings", { sensorMinutes: 10 })).code, 403);
  assert.equal(getSensorMinutes(), 3);
  assert.equal(msToNextUpdate(), 2 * MINUTE); // a refused change does not restart the countdown
  for (const good of [1, 60]) assert.equal((await boss("PUT", "/settings", { sensorMinutes: good })).code, 200);
});

test("a stopped timer stays stopped when the setting changes", () => {
  setSensorMinutes(7);
  assert.equal(msToNextUpdate(), null);
});
