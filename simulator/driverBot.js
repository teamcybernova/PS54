// A BOT DRIVER. It does with the API what the driver page does with a person in front of it: checklist, on duty,
// drive to the next stop, "Mark as collected", "Can't collect", unload at the depot, off duty. Without a
// connection it saves its actions and sends them later, like frontend/src/services/queue.js.
import { MINUTE } from "./world.js";

export const STEP_MS = 10_000; // the driver page asks for the route this often
const POSITION_EVERY_MS = 30_000;
const IDLE_MS = 10 * MINUTE; // nothing to do for so long and a truck that is half full: unload it
const WORTH_IT = 0.5;
const END_RESERVE_MS = 22 * MINUTE; // for the last unloading
const CHECKLIST = { items: { fuel: true, tyres: true, brakes: true, lift: true } };
// The smallest thing that is a JPEG for the backend.
export const PHOTO = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from("SIMULATED PHOTO")]).toString("base64");

export class DriverBot {
  phase = "off"; // off, driving, serving, toDepot, unloading, idle, broken, finished
  queue = []; // actions without a connection
  done = new Set(); // dustbins of those actions
  view = null; // the last answer of /my/route
  target = null;
  until = 0;
  silentUntil = 0;
  positionAt = 0;
  idleSince = null;
  isEnding = false;
  isFull = false; // a dustbin did not fit
  lastStep = null;
  actions = 0;
  lost = 0; // stops that moved to another driver while this one was there

  constructor({ id, truck, call, clock, world, random, sensors, depot, log }) {
    Object.assign(this, { id, truck, call, clock, world, random, sensors, depot, log });
    this.gps = random.stream(`gps:${truck.key}`);
    this.breakdowns = [...truck.breakdowns];
    this.silences = [...truck.silences];
    this.shifts = [...truck.shifts];
  }

  get name() { return this.truck.name; }
  get isSilent() { return this.clock.now < this.silentUntil; }
  get isWorking() { return !["off", "finished", "broken"].includes(this.phase); }

  // GPS is never exact.
  get point() {
    const off = () => (this.gps() - 0.5) * 0.0002; // about 10 m
    return { latitude: this.truck.latitude + off(), longitude: this.truck.longitude + off() };
  }

  async step() {
    const { now } = this.clock;
    const ms = now - (this.lastStep ?? now);
    this.lastStep = now;
    this.world.advance(now);
    await this.#meetEvents(now);
    if (!this.isSilent && this.queue.length > 0) await this.#sync();

    if (this.phase === "off") return this.#startShift(now);
    if (this.phase === "broken") {
      if (now >= this.until && !this.isSilent && this.queue.length === 0) await this.#goOnDuty("is repaired and back on duty");
      return;
    }
    if (this.phase !== "finished") await this.#work(now, ms);
  }

  async #meetEvents(now) {
    while (this.silences[0]?.at <= now) {
      const { ms } = this.silences.shift();
      if (!this.isWorking) continue;
      this.silentUntil = now + ms;
      this.log("offline", `${this.name} has no connection for ${Math.max(1, Math.round(ms / MINUTE))} min.`);
    }
    while (this.breakdowns[0]?.at <= now) {
      const { repairMs } = this.breakdowns.shift();
      if (!this.isWorking) continue;
      this.phase = "broken";
      this.until = now + repairMs;
      this.target = null;
      this.log("breakdown", `The truck of ${this.name} breaks down.`);
      await this.#act("stop", null, { type: "breakdown", ...this.point });
    }
  }

  // ---- Duty ----

  async #startShift(now) {
    while (this.shifts.length > 0 && this.shifts[0].to - now < 60 * MINUTE) this.shifts.shift();
    if (!this.shifts[0] || now < this.shifts[0].from) return;
    this.shift = this.shifts.shift();
    this.isEnding = false;
    await this.#goOnDuty("starts the shift");
  }

  async #goOnDuty(text) {
    await this.call("POST", "/my/checklist", CHECKLIST);
    const { code, data } = await this.call("PUT", "/my/duty", { isOnline: true, ...this.point });
    if (code !== 200) { // for example while the handler looks at the checklist
      this.log("driver", `${this.name} cannot go on duty: ${data.error}`);
      this.phase = "broken";
      this.until = this.clock.now + 2 * MINUTE;
      return;
    }
    this.phase = "idle";
    this.idleSince = this.clock.now;
    this.log("duty", `${this.name} ${text}.`);
  }

  async #endShift() {
    const { code } = await this.call("PUT", "/my/duty", { isOnline: false, type: "shiftEnded", ...this.point });
    if (code !== 200) return; // again in the next step
    this.phase = this.shifts.length > 0 ? "off" : "finished";
    this.target = null;
    this.log("duty", `${this.name} ends the shift.`);
  }

  // ---- Working ----

  async #work(now, ms) {
    if (!this.isSilent) await this.#refresh(now);
    if (!this.view) return;
    // The handler gave the stops away while the phone was silent, and switched the driver off duty.
    if (!this.view.driver.isOnline && !this.isSilent && this.queue.length === 0) return this.#goOnDuty("is heard again and goes back on duty");

    if (this.phase === "unloading") return now >= this.until ? this.#finishUnloading() : undefined;
    const stops = this.view.stops.filter((bin) => bin.status === "Collection Required" && !this.view.problems[bin.id] && !this.done.has(bin.id));
    if (this.target && !stops.some((bin) => bin.id === this.target.id)) {
      if (this.phase === "serving") { this.lost++; this.log("driver", `${this.target.id} was taken from ${this.name} while the driver was there.`); }
      this.target = null;
      this.phase = "driving";
    }
    if (this.phase === "serving") return now >= this.until ? this.#finishStop() : undefined;

    const wayHome = (this.world.kmTo(this.truck, this.depot) / 13) * 60 * MINUTE;
    if (this.shift && now + wayHome + END_RESERVE_MS >= this.shift.to) this.isEnding = true;
    if (this.phase === "toDepot" || this.isEnding || this.isFull || this.view.mustUnload) return this.#driveToDepot(now, ms);

    const [next] = stops;
    if (!next) {
      if (this.phase !== "idle") { this.phase = "idle"; this.idleSince = now; }
      if (this.truck.litres >= this.truck.capacityL * WORTH_IT && now - this.idleSince >= IDLE_MS) this.phase = "toDepot";
      return;
    }
    this.target = next;
    this.phase = "driving";
    if (this.world.drive(this.truck, next, ms)) await this.#arrive(next, now);
  }

  async #refresh(now) {
    if (now - this.positionAt >= POSITION_EVERY_MS) {
      this.positionAt = now;
      await this.call("PUT", "/my/position", this.point);
    }
    const { code, data } = await this.call("GET", "/my/route");
    if (code !== 200) return;
    this.view = data;
    for (const { number } of data.messages) await this.call("POST", `/my/messages/${number}/seen`);
  }

  async #arrive(stop, now) {
    const bin = this.world.bins.get(stop.id);
    if (this.world.isBlocked(bin)) {
      this.log("blocked", `The road to ${bin.id} (${bin.location}) is blocked for ${this.name}.`);
      return this.#act("problem", bin.id, { type: "blocked", photo: PHOTO });
    }
    // Emptied a moment ago, but the sensor still says that it is full: then the sensor is the problem.
    const rejected = this.view.rejected[bin.id];
    if (rejected?.reason === "stillFull" && bin.last?.truck === this.truck && this.world.level(bin) < 30) {
      this.log("driver", `${this.name} says that the sensor of ${bin.id} is wrong.`);
      return this.#act("problem", bin.id, { type: "damaged", photo: PHOTO });
    }
    this.phase = "serving";
    this.until = now + this.world.serviceMs(bin);
  }

  async #finishStop() {
    const bin = this.world.bins.get(this.target.id);
    this.target = null;
    this.phase = "driving";
    if (!this.world.pickUp(this.truck, bin)) {
      this.isFull = true;
      this.log("driver", `${bin.id} does not fit into the truck of ${this.name}.`);
      return this.#act("problem", bin.id, { type: "truckFull" });
    }
    this.sensors.hurry(bin.id);
    const { left, before } = bin.last;
    this.log(left > 15 ? "partial" : "collect", `${this.name} empties ${bin.id} (${bin.location}) from ${Math.round(before)}% to ${Math.round(left)}%.`);
    const { code, data } = await this.#act("collect", bin.id, this.point);
    if (code === 409 && data.code === "farAway") await this.#act("collect", bin.id, { ...this.point, confirmed: true });
  }

  async #driveToDepot(now, ms) {
    this.phase = "toDepot";
    this.target = null;
    if (!this.world.drive(this.truck, this.depot, ms)) return;
    if (this.truck.litres === 0 && !this.view.mustUnload) {
      this.isFull = false;
      if (this.isEnding && !this.isSilent && this.queue.length === 0) return this.#endShift();
      this.phase = "idle";
      this.idleSince = now;
      return;
    }
    this.phase = "unloading";
    this.until = now + this.world.unloadMs(this.truck);
  }

  async #finishUnloading() {
    this.log("unload", `${this.name} unloads ${Math.round(this.truck.litres)} L (${Math.round((this.truck.litres / this.truck.capacityL) * 100)}% of the truck).`);
    this.world.unload(this.truck);
    this.isFull = false;
    this.phase = "idle";
    this.idleSince = this.clock.now;
    await this.#act("unload", null, this.point);
    if (!this.isSilent) await this.#refresh(this.clock.now); // otherwise the old "must unload" counts
  }

  // ---- Actions, also without a connection ----

  async #act(kind, binId, body) {
    const action = { kind, binId, body, at: new Date(this.clock.now).toISOString(), actionId: this.random.uuid(`action:${this.truck.key}:${this.actions++}`) };
    if (this.isSilent || this.queue.length > 0) {
      this.queue.push(action);
      if (binId) this.done.add(binId);
      if (kind === "unload") this.view = { ...this.view, mustUnload: false };
      return { code: 0, data: {} };
    }
    return this.#send(action, false);
  }

  #send({ kind, binId, body, at, actionId }, isLate) {
    const path = { collect: `/my/stops/${binId}/collect`, problem: `/my/stops/${binId}/problem`, stop: "/my/cant-continue", unload: "/my/unload" }[kind];
    return this.call("POST", path, { ...body, actionId, at, ...(kind === "collect" && { confirmed: body.confirmed || isLate }) });
  }

  async #sync() {
    const count = this.queue.length;
    while (this.queue.length > 0) {
      const { code } = await this.#send(this.queue[0], true);
      if (code >= 500) return; // again in the next step
      this.queue.shift();
    }
    this.done.clear();
    this.log("offline", `${this.name} is connected again and sends ${count} saved ${count === 1 ? "action" : "actions"}.`);
  }
}
