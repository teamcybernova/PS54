// Starts the real backend inside the simulation: the same server.js, with its own database file and port and the
// simulated clock. Everything here is about never touching anything real.
import { createServer } from "node:net";
import { mkdirSync, rmSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { tmpdir } from "node:os";
import path from "node:path";

// Not in the project folder: on a slow drive, like a USB stick, creating the tables took minutes. It is thrown away anyway.
export const DATA = path.join(tmpdir(), "civicloop-simulator");

const isFree = (port) => new Promise((resolve) => {
  const probe = createServer().once("error", () => resolve(false)).once("listening", () => probe.close(() => resolve(true)));
  probe.listen(port);
});

// onProblem(text): what the backend writes with console.error, for example a job that failed.
// Returns { dbFile, handler: { username, password } }.
export async function startBackend({ clock, port, onProblem }) {
  if (!(await isFree(port))) throw new Error(`Port ${port} is already in use. Is another simulation running? Choose another one with --port.`);
  mkdirSync(DATA, { recursive: true });
  const dbFile = path.join(DATA, `simulation-${port}.db`);
  for (const ending of ["", "-journal", "-wal", "-shm"]) rmSync(dbFile + ending, { force: true }); // only ever files of the simulator

  // These win over backend/.env, which the backend reads only for what is missing here.
  Object.assign(process.env, {
    PORT: String(port), DB_FILE: dbFile, SMS_PROVIDER: "log", OSRM_URL: "", OSRM_GAP_MS: "0", ALLOWED_ORIGINS: "", TRUST_PROXY: "", AUTO_ASSIGN_SECONDS: "",
    TWILIO_ACCOUNT_SID: "", TWILIO_AUTH_TOKEN: "", TWILIO_FROM: "",
  });
  // The second lock: nothing in this process can reach another computer with fetch.
  globalThis.fetch = async (address) => { throw new Error(`The simulation blocked a call to ${new URL(address).host}.`); };

  const config = await import("../backend/config.js");
  if (config.SMS.provider !== "log" || config.OSRM_URL !== "" || config.PORT !== port) throw new Error("The settings of the simulation did not reach the backend. Nothing was started.");

  clock.install();
  const { db } = await import("../backend/database/db.js");
  const opened = db.prepare("PRAGMA database_list").get().file;
  if (path.resolve(opened).toLowerCase() !== dbFile.toLowerCase()) throw new Error(`The backend opened ${opened} instead of the database of the simulation.`);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = OFF"); // this file may be lost, so do not wait for the disk

  // The backend writes its SQL anew for each call. At many times the real speed that costs more than the work
  // itself, so the same text is compiled once. The results are the same.
  const statements = new Map();
  const compile = db.prepare.bind(db);
  db.prepare = (sql) => statements.get(sql) ?? statements.set(sql, compile(sql)).get(sql);

  const handler = { username: "sim-handler", password: randomBytes(9).toString("base64url") };
  const { saveHandler } = await import("../backend/services/authService.js"); // what "npm run setup" does
  await saveHandler(handler.username, handler.password);

  const write = console.error;
  console.error = (...parts) => onProblem(parts.map((part) => part?.stack ?? String(part)).join(" "), write);
  const log = console.log;
  console.log = () => {}; // the greeting of the backend has the address of the real one
  await import("../backend/server.js");
  for (let tries = 0; await isFree(port); tries++) {
    if (tries > 200) throw new Error("The simulated backend did not start.");
    await new Promise(setImmediate);
  }
  console.log = log;
  return { dbFile, handler, config };
}
