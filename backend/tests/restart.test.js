// The real server with a database file, stopped and started again while a countdown runs. No browser is open.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const folder = mkdtempSync(path.join(tmpdir(), "ps54-"));
Object.assign(process.env, { DB_FILE: path.join(folder, "test.db"), OSRM_URL: "", AUTO_ASSIGN_SECONDS: "3" });
const { db } = await import("../database/db.js");
const { setDuty } = await import("../services/fleetService.js");

let server = null;
const PORT = "50541";
const backend = path.join(import.meta.dirname, "..");
async function start() {
  server = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", "server.js"], { cwd: backend, env: { ...process.env, PORT }, stdio: "ignore" });
  await until(() => fetch(`http://127.0.0.1:${PORT}/api/health`).then((answer) => answer.ok, () => false));
}
const kill = () => new Promise((done) => { server.once("exit", done); server.kill(); });
async function until(isTrue) {
  for (const end = Date.now() + 15_000; Date.now() < end;) {
    if (await isTrue()) return;
    await new Promise((done) => setTimeout(done, 50));
  }
  assert.fail("This took too long.");
}
const count = (driverId) => db.prepare("SELECT COUNT(*) AS n FROM assignments WHERE driverId = ?").get(driverId).n;
const open = () => db.prepare("SELECT number, assignAt FROM alerts WHERE kind = 'driverAway' AND seenAt IS NULL").get();

after(async () => {
  if (server.exitCode === null && server.signalCode === null) await kill();
  db.close();
  rmSync(folder, { recursive: true, force: true });
});

test("the deadline survives a restart, and the dustbins move although it passed while the backend was off", async () => {
  setDuty("D1", true);
  setDuty("D2", true);
  setDuty("D1", false);
  const alert = open();
  const all = count("D1");
  assert.ok(all >= 5);
  await start();
  await kill();
  assert.deepEqual([open(), count("D1")], [alert, all]); // the same deadline, and nothing moved
  await until(() => new Date().toISOString() > alert.assignAt);
  assert.equal(count("D1"), all);
  await start();
  await until(() => count("D1") === 0);
  assert.deepEqual([count("D2"), open()], [all, undefined]);
});
