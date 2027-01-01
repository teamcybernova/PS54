// VIRTUAL SENSORS. Each dustbin has one that behaves like the ESP32 in esp32/: it measures the distance to the
// waste and sends it with its own device key. No real device is involved: the keys exist only in the database of
// the simulation.
import { HOUR, MINUTE } from "./world.js";

const EMPTY_CM = 100;
const FULL_CM = 10;
const QUICK_MS = 20_000; // like SEND_EVERY_MS of the ESP32
const QUICK_FOR_MS = 4 * MINUTE; // after a pickup. All the time would be 20 000 calls an hour for 100 dustbins
const GAP_MS = 4000; // the backend refuses readings that follow faster than INGEST_MIN_SECONDS

// How a sensor can fail. "full": something sticks to it, so it always says 100%.
const FAULTS = ["silent", "silent", "noEcho", "full"];

export class Sensors {
  constructor({ api, clock, world, random, chances, readingSeconds, log }) {
    Object.assign(this, { api, clock, world, random, chances, log, every: readingSeconds * 1000 });
    this.all = new Map();
    this.failures = 0;
  }

  // keys: { binId: device key }
  start(keys) {
    for (const [binId, key] of Object.entries(keys)) {
      const sensor = { bin: this.world.bins.get(binId), key, sentAt: 0, quickUntil: 0, fault: null, noise: this.random.stream(`noise:${binId}`) };
      this.all.set(binId, sensor);
      this.#plan(sensor, this.clock.now + this.random.of(`first:${binId}`) * this.every);
      for (let at = this.clock.now, hour = 0; at < this.world.endAt; at += HOUR, hour++) {
        const name = `${binId}:${hour}`;
        if (this.random.chance(`sensor:${name}`, this.chances.sensor)) this.clock.at(at + this.random.of(`sensorAt:${name}`) * HOUR, () => this.#fail(sensor, name));
      }
    }
  }

  #plan(sensor, time) {
    this.clock.cancel(sensor.job);
    sensor.job = this.clock.at(time, async () => {
      this.#plan(sensor, this.clock.now + (this.clock.now < sensor.quickUntil ? QUICK_MS : this.every));
      await this.#measure(sensor);
    });
  }

  // Somebody was at the dustbin.
  hurry(binId) {
    const sensor = this.all.get(binId);
    sensor.quickUntil = this.clock.now + QUICK_FOR_MS;
    this.#plan(sensor, Math.max(sensor.sentAt + GAP_MS, this.clock.now + GAP_MS));
  }

  async #measure(sensor) {
    if (sensor.fault === "silent") return;
    this.world.advance(this.clock.now);
    sensor.sentAt = this.clock.now;
    const level = sensor.fault === "full" ? 100 : Math.min(100, Math.max(0, this.world.level(sensor.bin) + (sensor.noise() - 0.5) * 1.5));
    const distanceCm = sensor.fault === "noEcho" ? null : Math.round((EMPTY_CM - (level / 100) * (EMPTY_CM - FULL_CM)) * 10) / 10;
    await this.api.send("POST", "/ingest/readings", { body: { distanceCm }, headers: { "X-Device-Key": sensor.key } });
  }

  #fail(sensor, name) {
    if (sensor.fault) return;
    sensor.fault = FAULTS[Math.floor(this.random.of(`fault:${name}`) * FAULTS.length)];
    this.failures++;
    this.log("sensor", `The sensor of ${sensor.bin.id} fails: ${{ silent: "it sends nothing", noEcho: "it hears no echo", full: "it always says 100%" }[sensor.fault]}.`);
    this.clock.after(this.random.between(`faultFor:${name}`, 20, 90) * MINUTE, () => this.repair(sensor.bin.id));
  }

  repair(binId) {
    const sensor = this.all.get(binId);
    if (!sensor.fault) return;
    sensor.fault = null;
    this.log("sensor", `The sensor of ${binId} works again.`);
  }

  isFaulty(binId) { return this.all.get(binId).fault !== null; }
}

export const DISTANCES = { emptyCm: EMPTY_CM, fullCm: FULL_CM };
