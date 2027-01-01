// THE BOT HANDLER. One person who looks at "To decide" and "Fleet & Duty", needs some minutes to react and does
// one thing after the other. What a real handler would hear on the phone or see on a photo comes from the world.
import { MINUTE } from "./world.js";

export const STEP_MS = 15_000;
const FLEET_EVERY_MS = 60_000;
const TRY_AGAIN_MS = 2 * MINUTE; // nobody could take the dustbins

export class HandlerBot {
  seen = new Map(); // "problem:3" -> when it will be looked at
  later = []; // { at, text, work } for example: the road is free again
  busyUntil = 0;
  fleet = null;
  fleetAt = -Infinity;
  refused = []; // handovers that nobody could take
  decisions = 0;
  reactions = []; // minutes until each decision

  // drivers: the bots, only for "calling" them
  constructor({ call, clock, world, random, sensors, drivers, minutes, log, onFleet }) {
    Object.assign(this, { call, clock, world, random, sensors, drivers, minutes, log, onFleet });
  }

  async step() {
    const { now } = this.clock;
    if (now - this.fleetAt >= FLEET_EVERY_MS) {
      this.fleetAt = now;
      const { code, data } = await this.call("GET", "/fleet");
      if (code === 200) await this.onFleet((this.fleet = data));
    }
    const { code, data } = await this.call("GET", "/reviews");
    if (code !== 200 || now < this.busyUntil) return;

    const due = this.later.findIndex((item) => item.at <= now);
    if (due >= 0) {
      const [{ work }] = this.later.splice(due, 1);
      await work();
      return this.#rest(now);
    }
    const open = [
      ...data.alerts.map((item) => ["alert", item]), ...data.verifications.filter((item) => item.state !== "waiting").map((item) => ["check", item]),
      ...data.problems.map((item) => ["problem", item]), ...data.reports.map((item) => ["report", item]), ...data.flags.map((item) => ["flag", item]),
      ...data.checklists.map((item) => ["checklist", item]), ...(this.fleet?.trucks ?? []).filter((truck) => truck.unloadAskedAt).map((truck) => ["truck", { ...truck, number: `${truck.id}@${truck.unloadAskedAt}` }]),
    ];
    for (const [kind, item] of open) {
      const key = `${kind}:${item.number}`;
      const first = this.seen.get(key);
      // Mostly a little faster than the average, sometimes much slower.
      if (!first) { this.seen.set(key, { since: now, at: now + Math.min(4, -Math.log(1 - this.random.of(`delay:${key}`) * 0.98)) * this.minutes * MINUTE }); continue; }
      if (first.isDone || now < first.at) continue;
      first.isDone = true;
      this.decisions++;
      this.reactions.push((now - first.since) / MINUTE);
      const again = await this.#handle(kind, item, now);
      if (again) Object.assign(first, { isDone: false, since: now, at: now + again });
      return this.#rest(now);
    }
  }

  // Reading, calling and typing take time too.
  #rest(now) { this.busyUntil = now + this.random.between(`typing:${now}`, 15, 45) * 1000; }
  #plan(at, work) { this.later.push({ at, work }); }

  // Returns after how long it must be looked at again, or nothing.
  async #handle(kind, item, now) {
    switch (kind) {
      case "alert": return item.kind === "driverAway" && item.pending > 0 ? this.#assign(item) : void await this.call("POST", `/alerts/${item.number}/seen`);
      case "check": return this.#decideCheck(item);
      case "problem": return this.#decideProblem(item, now);
      case "report": return this.#decideReport(item);
      case "flag": return this.#decideFlag(item, now);
      case "checklist": return void await this.call("POST", `/checklists/${item.number}`, { approve: true, reason: "The workshop says it is OK" });
      case "truck": return this.#confirmTruck(item);
    }
  }

  // "Assign now": the plan first, then exactly that plan.
  async #assign({ number, driverId, driverName, pending }) {
    const { code, data } = await this.call("GET", "/fleet");
    const driverIds = code === 200 ? data.drivers.filter((driver) => driver.isOnline && !driver.isSilent && driver.id !== driverId).map((driver) => driver.id) : [];
    const refuse = (why) => {
      this.refused.push({ at: this.clock.now, driverId, alert: number, why });
      this.log("failed", `Nobody can take the ${pending} dustbins of ${driverName} now (${why}).`);
      return TRY_AGAIN_MS;
    };
    if (driverIds.length === 0) return refuse("no other driver is on duty");
    const plan = await this.call("POST", `/fleet/drivers/${driverId}/handover/plan`, { driverIds });
    if (plan.code !== 200) return refuse(plan.data.code ?? plan.data.error);
    if (plan.data.moves.length === 0) return refuse([...new Set(plan.data.stuck.map((item) => item.reason))].join(", "));
    const answer = await this.call("POST", `/fleet/drivers/${driverId}/handover`, {
      driverIds, alert: number, reason: "Driver is away", plan: Object.fromEntries(plan.data.moves.map((move) => [move.binId, move.driverId])),
    });
    if (answer.code !== 200) return refuse(answer.data.code ?? answer.data.error);
    this.log("assign", `The handler gives ${plan.data.moves.length} of ${pending} dustbins of ${driverName} to other drivers.`);
    return plan.data.stuck.length > 0 ? TRY_AGAIN_MS : undefined;
  }

  // The driver says on the phone how much is left.
  async #decideCheck({ number, binId, state, actionAt }) {
    const { last } = this.world.bins.get(binId);
    const wasThere = last && last.at >= Date.parse(actionAt) - 10 * MINUTE;
    const approve = Boolean(wasThere) && last.left <= (state === "partly" ? 24 : 30);
    await this.call("POST", `/reviews/${number}`, { approve, reason: approve ? "The driver says it is empty" : "Not empty enough, go back" });
    this.log("handler", `The handler ${approve ? "approves" : "rejects"} ${binId}.`);
  }

  async #decideProblem({ number, binId, type, driverName, readingLevel }, now) {
    if (type === "truckFull" || type === "breakdown") {
      await this.call("POST", `/problems/${number}`, { decision: type === "truckFull" ? "full" : "releaseAll" });
      return this.log("handler", `The handler confirms: ${type === "truckFull" ? "the truck is full" : "a breakdown"} (${driverName}).`);
    }
    const isWrong = type === "damaged" && readingLevel !== null && Math.abs(readingLevel - this.world.level(this.world.bins.get(binId))) > 15;
    if (isWrong) {
      // The app then asks to clean the sensor. When nobody has to go there any more, the problem is closed too.
      const { data } = await this.call("POST", `/problems/${number}/reading`, { isRight: false });
      if (!data.problems?.some((problem) => problem.number === number)) return this.log("handler", `The handler says that the reading of ${binId} is wrong.`);
    }
    await this.call("POST", `/problems/${number}`, { decision: "hold" });
    this.log("handler", `The handler puts ${binId} on hold (${type}).`);
    // A real handler hears when it is solved, or asks again.
    const free = async () => {
      if (type === "damaged") this.sensors.repair(binId);
      if (type === "blocked" && this.world.isBlocked(this.world.bins.get(binId))) return this.#plan(this.clock.now + 15 * MINUTE, free);
      await this.call("POST", `/bins/${binId}/end-hold`);
      this.log("handler", `${binId} can be collected again.`);
    };
    this.#plan(now + this.random.between(`hold:${number}`, 25, 50) * MINUTE, free);
  }

  // The photo shows whether it is true.
  async #decideReport({ number, binId, readingLevel }) {
    const level = this.world.level(this.world.bins.get(binId));
    const isTrue = level >= 76;
    if (isTrue && readingLevel !== null && readingLevel < 76) await this.call("POST", `/citizen-reports/${number}/reading`, { isRight: false });
    await this.call("POST", `/citizen-reports/${number}`, { decision: isTrue ? "collect" : "rejected" });
    this.log("handler", `The handler ${isTrue ? "sends a driver to" : "rejects the report about"} ${binId}.`);
  }

  async #decideFlag({ number, binId, kind, level }, now) {
    if (kind === "cleaning") {
      // A technician goes there.
      this.#plan(now + this.random.between(`clean:${number}`, 20, 45) * MINUTE, async () => {
        this.sensors.repair(binId);
        const { data } = await this.call("GET", "/reviews");
        if (data.flags.some((flag) => flag.number === number)) await this.call("POST", `/sensor-flags/${number}`, { decision: "cleaned" });
        this.log("handler", `The sensor of ${binId} was cleaned.`);
      });
      return;
    }
    const isRight = Math.abs(level - this.world.level(this.world.bins.get(binId))) <= 15;
    await this.call("POST", `/sensor-flags/${number}`, { decision: isRight ? "right" : "wrong" });
    this.log("handler", `The handler says that the reading of ${binId} (${Math.round(level)}%) is ${isRight ? "right" : "wrong"}.`);
  }

  async #confirmTruck({ id, plate }) {
    await this.call("POST", `/fleet/trucks/${id}/unloaded`);
    this.fleetAt = -Infinity; // look again
    this.log("handler", `The handler confirms that ${plate} is empty.`);
  }
}
