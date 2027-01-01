// IS EVERYTHING STILL TRUE? Looks once a simulated minute at what the app says and at its database, through a
// second connection that can only read. The rules are written again here and not taken from the backend, so a
// mistake there is found.
import { DatabaseSync } from "node:sqlite";
import { MINUTE } from "./world.js";

const LONG_WAIT_MS = 10 * MINUTE; // a dustbin without a driver for so long is a failed assignment
const TINY = 0.11; // the backend rounds litres to one decimal

export class Checks {
  broken = { twoDrivers: [], overCapacity: [], noReading: [] };
  rounds = 0;
  verified = 0; // by the sensor
  approved = 0; // by the handler
  emptied = { wrong: 0 }; // verified by the sensor, although the dustbin was not emptied
  highestPlan = 0; // collected + assigned, as a share of the truck
  waiting = new Map(); // binId -> { since, reason, isCounted }
  failed = new Map(); // reason -> how many dustbins
  #lastCheck = 0;
  #known = new Set();

  constructor({ dbFile, clock, world, log }) {
    Object.assign(this, { clock, world, log });
    this.db = new DatabaseSync(dbFile, { readOnly: true });
  }

  #fail(rule, key, text) {
    if (this.#known.has(`${rule} ${key}`)) return; // once is enough
    this.#known.add(`${rule} ${key}`);
    this.broken[rule].push({ at: this.clock.now, text });
    this.log("error", text);
  }

  // fleet: the answer of GET /fleet, asked at this moment.
  look(fleet) {
    this.rounds++;
    this.#twoDrivers(fleet);
    this.#capacity(fleet);
    this.#readings();
    this.#withoutDriver(fleet.waiting);
  }

  #twoDrivers({ routes }) {
    const owners = new Map();
    for (const [driverId, { stops }] of Object.entries(routes)) {
      for (const binId of stops) {
        if (owners.has(binId)) this.#fail("twoDrivers", binId, `${binId} is on the routes of ${owners.get(binId)} and ${driverId}.`);
        owners.set(binId, driverId);
      }
    }
    for (const { binId, n } of this.db.prepare("SELECT binId, COUNT(DISTINCT driverId) AS n FROM assignments GROUP BY binId HAVING n > 1").all()) this.#fail("twoDrivers", binId, `${binId} is assigned to ${n} drivers.`);
    const other = this.db.prepare(
      `SELECT v.binId, v.driverId, a.driverId AS owner FROM verifications v LEFT JOIN assignments a ON a.binId = v.binId
       WHERE v.state IN ('waiting', 'review', 'partly') AND a.driverId IS NOT v.driverId`
    ).all();
    for (const { binId, driverId, owner } of other) this.#fail("twoDrivers", binId, `${binId} is checked for ${driverId}, but belongs to ${owner ?? "nobody"}.`);
  }

  #capacity({ trucks, drivers }) {
    for (const truck of trucks) if (truck.collectedL > truck.capacityL + TINY) this.#fail("overCapacity", truck.id, `The app says that ${truck.plate} holds ${truck.collectedL} L of ${truck.capacityL} L.`);
    for (const truck of this.world.trucks) if (truck.litres > truck.capacityL + TINY) this.#fail("overCapacity", truck.key, `${truck.plate} really holds ${Math.round(truck.litres)} L of ${truck.capacityL} L.`);
    for (const { load } of drivers) if (load.capacityL) this.highestPlan = Math.max(this.highestPlan, (load.collectedL + load.assignedL) / load.capacityL);
  }

  // Every stop that the sensor verified needs 3 accepted readings of this sensor after the button, a low level
  // and a real fall.
  #readings() {
    const limits = Object.fromEntries(this.db.prepare("SELECT name, value FROM settings").all().map(({ name, value }) => [name, Number(value)]));
    const { verifiedMax = 15, minDrop = 20 } = limits;
    for (const check of this.db.prepare("SELECT * FROM verifications WHERE number > ? AND state NOT IN ('waiting', 'review', 'partly') ORDER BY number").all(0)) {
      if (this.#known.has(`check ${check.number}`)) continue;
      this.#known.add(`check ${check.number}`);
      if (check.state === "approved") this.approved++;
      if (check.state !== "verified") continue;
      this.verified++;
      const levels = this.db.prepare("SELECT level FROM readings WHERE binId = ? AND number > ? AND at <= ? AND accepted = 1 AND source = 'sensor' ORDER BY number DESC LIMIT 3")
        .all(check.binId, check.afterReading, check.endedAt).map((row) => row.level).sort((a, b) => a - b);
      if (levels.length < 3) this.#fail("noReading", check.number, `${check.binId} was verified with only ${levels.length} readings.`);
      else if (levels[1] > verifiedMax || check.baseline - levels[1] < minDrop - 0.01) this.#fail("noReading", check.number, `${check.binId} was verified although its level went from ${check.baseline}% to ${levels[1]}%.`);
      // Was somebody really there? last: the newest pickup of this dustbin.
      const last = this.world.bins.get(check.binId)?.last;
      if (!last || last.at < Date.parse(check.actionAt) - 30 * MINUTE) this.emptied.wrong++;
    }
  }

  // Why dustbins that must be collected have no driver.
  #withoutDriver(waiting) {
    const now = this.clock.now;
    const reasons = new Map(waiting.map(({ binId, reason }) => [binId, reason]));
    for (const binId of this.waiting.keys()) if (!reasons.has(binId)) this.waiting.delete(binId);
    for (const [binId, reason] of reasons) {
      const item = this.waiting.get(binId) ?? { since: now, isCounted: false };
      this.waiting.set(binId, { ...item, reason });
      if (item.isCounted || now - item.since < LONG_WAIT_MS) continue;
      this.waiting.get(binId).isCounted = true;
      this.failed.set(reason, (this.failed.get(reason) ?? 0) + 1);
    }
  }

  // What the backend could not move by itself after a driver was away.
  get notMoved() { return this.db.prepare("SELECT COUNT(*) AS n FROM decisions WHERE result = 'notMoved'").get().n; }

  close() { this.db.close(); }
}
