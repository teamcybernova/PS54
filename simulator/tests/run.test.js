// The whole simulation, as somebody starts it: short, with many events. That it repeats, and that it touches
// nothing real.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { DATA } from "../backend.js";
import { finish, root, start } from "./start.js";

const folder = mkdtempSync(path.join(tmpdir(), "ps54-sim-"));
after(() => rmSync(folder, { recursive: true, force: true }));

const EVENTS = ["--breakdown", "0.9", "--offline", "0.9", "--blocked", "0.3", "--sensor", "0.3", "--partial", "0.9", "--report", "1", "--handler-minutes", "1"];
const SMALL = ["--hours", "1.5", "--drivers", "3", "--bins", "24", "--start", "2027-01-04T17:00"]; // the busy hours
async function simulate(port, name, args, env) {
  const out = path.join(folder, name);
  const { code, text } = await finish(start(port, ["--speed", "max", "--no-page", "--out", out, ...args], env));
  const file = existsSync(out) && readdirSync(out).find((item) => item.endsWith(".json"));
  return { code, text, results: file ? JSON.parse(readFileSync(path.join(out, file), "utf8")) : null };
}
// The real database, if there is one. It must stay as it is, byte for byte.
const real = path.join(root, "backend", "database", "waste.db");
const fingerprint = () => (existsSync(real) ? createHash("sha256").update(readFileSync(real)).digest("hex") : null);

test("a run with many events keeps the rules, repeats with its seed and touches nothing real", async () => {
  const before = fingerprint();
  // Settings that would be real: the simulation must not use them.
  const danger = { DB_FILE: real, SMS_PROVIDER: "twilio", TWILIO_ACCOUNT_SID: "AC1", TWILIO_AUTH_TOKEN: "x", TWILIO_FROM: "+10000000000", OSRM_URL: "https://router.project-osrm.org" };
  const [first, second] = await Promise.all([simulate(50610, "a", [...SMALL, ...EVENTS, "--seed", "same"]), simulate(50620, "b", [...SMALL, ...EVENTS, "--seed", "same"], danger)]);
  assert.equal(first.code, 0, first.text);
  assert.equal(second.code, 0, second.text);
  assert.equal(fingerprint(), before, "waste.db changed. Was the real backend running during this test?");

  const { checks, app, fixed, events, errors, isSimulated } = first.results;
  assert.deepEqual([checks.twoDrivers, checks.overCapacity, checks.noReading, errors], [[], [], [], []]);
  assert.ok(isSimulated && checks.rounds >= 90 && app.collected > 0 && fixed.collected > 0);
  for (const name of ["breakdown", "offline", "sensorFailures", "partial", "reports"]) assert.ok(events[name] > 0, `no ${name}`);

  const withoutSpeed = ({ speed, ...rest }) => rest;
  assert.deepEqual(withoutSpeed(second.results), withoutSpeed(first.results));
  assert.match(first.text, /SIMULATED, not real data/);

  // Its own database, and no message to anybody.
  const db = new DatabaseSync(path.join(DATA, "simulation-50620.db"), { readOnly: true });
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM bins").get().n, 24);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM smsMessages WHERE status = 'sent'").get().n, 0);
  db.close();
});

test("wrong options and a port in use are refused before anything starts", async () => {
  const wrong = await finish(start(50640, ["--hours", "never"]));
  assert.equal(wrong.code, 2);
  assert.match(wrong.text, /--hours must be a number/);

  const other = createServer();
  await new Promise((resolve) => other.listen(50660, resolve));
  const busy = await finish(start(50660, ["--no-page"]));
  await new Promise((resolve) => other.close(resolve));
  assert.equal(busy.code, 1);
  assert.match(busy.text, /Port 50660 is already in use/);
});
