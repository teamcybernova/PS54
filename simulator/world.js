// THE INVENTED WORLD: what is really in each dustbin and truck, whatever the app believes. No network and no
// database here. The app and the fixed route each get their own world from the same seed, so waste, breakdowns
// and blocked roads are the same for both.
import { distanceKm } from "../frontend/src/services/collectionOrder.js";

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
const SLOT = 15 * MINUTE; // the random part of the filling changes this often
const SHIFT_HOURS = 8;
const NEEDS_AT = 76; // the same levels as COLLECTION_REQUIRED_AT, OVERFLOW_AT and OVERFLOW_ENDS_BELOW in
const OVER_AT = 95; //  backend/config.js (a test compares them)
const OVER_ENDS = 90;
export const LEVELS = { NEEDS_AT, OVER_AT, OVER_ENDS };

// litres: how much is thrown in during one hour of an average time. busy: hour -> how many times as much.
const KINDS = {
  market: { litres: 38, type: "wet", busy: { 6: 1.3, 7: 1.8, 8: 1.8, 9: 1.3, 17: 1.6, 18: 2, 19: 1.8, 20: 1.2 } },
  station: { litres: 32, type: "dry", busy: { 7: 1.4, 8: 2, 9: 2, 10: 1.4, 17: 1.7, 18: 2.1, 19: 1.9, 20: 1.3 } },
  homes: { litres: 15, type: "wet", busy: { 6: 1.4, 7: 2, 8: 1.8, 19: 1.4, 20: 1.9, 21: 1.7 } },
  offices: { litres: 17, type: "dry", busy: { 10: 1.3, 11: 1.5, 12: 1.9, 13: 2, 14: 1.6, 15: 1.3, 20: 0.3, 21: 0.2 } },
  seaside: { litres: 20, type: "dry", busy: { 6: 1.2, 16: 1.5, 17: 2, 18: 2.4, 19: 2.3, 20: 1.8 } },
  hospital: { litres: 10, type: "hazardous", busy: { 9: 1.5, 10: 1.7, 11: 1.5 } },
};
const NIGHT = 0.2; // from 23:00 to 5:00
const QUIET = 0.8; // every other hour that is not in "busy"

// Real areas of Mumbai with approximate places, like the sample data. share: how many of 100 dustbins.
const AREAS = [
  ["Crawford Market", 18.9472, 72.8345, "market", 11], ["Dadar Market", 19.0178, 72.843, "market", 10], ["Bhendi Bazaar", 18.959, 72.83, "market", 8],
  ["Byculla Station", 18.9767, 72.8331, "station", 7], ["CSMT", 18.9410, 72.8355, "station", 8], ["Mumbai Central", 18.9696, 72.8194, "station", 7],
  ["Lalbaug", 18.9915, 72.837, "homes", 9], ["Parel", 18.997, 72.84, "homes", 8], ["Nagpada", 18.9685, 72.8275, "homes", 7], ["Mazgaon", 18.967, 72.8437, "homes", 6],
  ["Worli Naka", 18.9995, 72.8184, "offices", 7], ["Lower Parel", 18.9935, 72.829, "offices", 5],
  ["Girgaon Chowpatty", 18.9558, 72.8155, "seaside", 3], ["Haji Ali", 18.9787, 72.8126, "seaside", 2], ["KEM Hospital", 19.0023, 72.8417, "hospital", 2],
];
const SPREAD = 0.0035; // degrees: about 350 m around the middle of the area

const NAMES = ["Asha", "Ravi", "Imran", "Neha", "Sunil", "Farida", "Joseph", "Meena", "Arjun", "Kavita"];

const factor = (kind, time) => {
  const hour = new Date(time).getHours();
  return hour >= 23 || hour < 5 ? NIGHT : KINDS[kind].busy[hour] ?? QUIET;
};

export class World {
  constructor({ random, startAt, hours, bins, drivers, chances, depot }) {
    Object.assign(this, { random, startAt, chances, depot, now: startAt, endAt: startAt + hours * HOUR });
    this.bins = new Map(makeBins(random, bins).map((bin) => [bin.id, bin]));
    this.trucks = makeTrucks({ random, drivers, hours, startAt, depot, chances });
    this.waits = []; // minutes from "needs collection" to "emptied"
    this.overflows = []; // { binId, at }
    this.spilledL = 0;
    this.overMinutes = 0;
    this.collected = 0;
    this.collectedL = 0;
    this.#look();
  }

  level(bin) { return Math.min(100, (bin.litres / bin.sizeL) * 100); }

  // Time passes. Called once a minute, and before anything that needs the exact level.
  advance(now) {
    const minutes = (now - this.now) / MINUTE;
    if (minutes <= 0) return;
    for (const bin of this.bins.values()) {
      const slot = Math.floor((this.now - this.startAt) / SLOT);
      if (bin.slot !== slot) {
        bin.slot = slot;
        bin.perMinute = (bin.litresPerHour * factor(bin.kind, this.now) * this.random.between(`fill:${bin.id}:${slot}`, 0.4, 1.6)) / 60;
      }
      bin.litres += bin.perMinute * minutes;
      if (bin.litres > bin.sizeL) {
        this.spilledL += bin.litres - bin.sizeL;
        bin.litres = bin.sizeL;
      }
      if (bin.isOver) this.overMinutes += minutes;
    }
    this.now = now;
    this.#look();
  }

  // Since when each dustbin needs a truck, and which ones overflow.
  #look() {
    for (const bin of this.bins.values()) {
      const level = this.level(bin);
      if (level >= NEEDS_AT) bin.needsSince ??= this.now;
      if (level >= OVER_AT && !bin.isOver) {
        bin.isOver = true;
        this.overflows.push({ binId: bin.id, at: this.now });
      } else if (level < OVER_ENDS) bin.isOver = false;
    }
  }

  // ---- Collecting ----

  // How much of it a driver leaves behind: nearly nothing, or sometimes a part.
  leftAfter(bin) {
    const name = `${bin.id}:${bin.pickups}`;
    const level = this.level(bin);
    let left = this.random.between(`rest:${name}`, 0, 6);
    if (this.random.chance(`partial:${name}`, this.chances.partial)) {
      left = this.random.chance(`half:${name}`, 0.35) ? this.random.between(`left:${name}`, 35, 60) : this.random.between(`left:${name}`, 18, 28);
    }
    return Math.min(left, level);
  }

  // The waste goes into the truck. Returns false when it does not fit.
  pickUp(truck, bin) {
    const left = this.leftAfter(bin);
    const litres = bin.litres - (bin.sizeL * left) / 100;
    if (truck.litres + litres > truck.capacityL) return false;
    const before = this.level(bin);
    truck.litres += litres;
    bin.litres -= litres;
    bin.pickups++;
    bin.last = { at: this.now, before, left, truck };
    if (left < NEEDS_AT) {
      if (bin.needsSince !== null) this.waits.push((this.now - bin.needsSince) / MINUTE);
      bin.needsSince = null;
    }
    if (left < OVER_ENDS) bin.isOver = false;
    this.collected++;
    this.collectedL += litres;
    return true;
  }

  unload(truck) {
    if (truck.litres > 0) truck.fills.push((truck.litres / truck.capacityL) * 100);
    truck.litres = 0;
  }

  // ---- Driving ----

  // Straight lines at a slow city speed, like the app plans without a road server. Slower in the rush hours.
  speedKmh(truck) {
    const hour = new Date(this.now).getHours();
    const rush = [8, 9, 18, 19].includes(hour) ? 0.75 : [10, 17, 20].includes(hour) ? 0.9 : 1.05;
    return 18 * rush * this.random.between(`traffic:${truck.key}:${Math.floor((this.now - this.startAt) / HOUR)}`, 0.85, 1.15);
  }
  kmTo(truck, place) { return distanceKm(truck, place); }

  // Returns true when the truck is there.
  drive(truck, place, ms) {
    const km = this.kmTo(truck, place);
    const possible = this.speedKmh(truck) * (ms / HOUR);
    if (km <= possible) {
      truck.km += km;
      truck.latitude = place.latitude;
      truck.longitude = place.longitude;
      return true;
    }
    truck.km += possible;
    truck.latitude += ((place.latitude - truck.latitude) * possible) / km;
    truck.longitude += ((place.longitude - truck.longitude) * possible) / km;
    return false;
  }

  serviceMs(bin) { return this.random.between(`service:${bin.id}:${bin.pickups}`, 2.5, 6) * MINUTE; }
  unloadMs(truck) { return this.random.between(`unload:${truck.key}:${truck.fills.length}`, 12, 18) * MINUTE; }

  // Each hour a road can be blocked for a while.
  isBlocked(bin) {
    const hour = Math.floor((this.now - this.startAt) / HOUR);
    return [hour - 1, hour].some((h) => {
      if (h < 0 || !this.random.chance(`blocked:${bin.id}:${h}`, this.chances.blocked)) return false;
      const from = this.startAt + (h + this.random.of(`blockedAt:${bin.id}:${h}`)) * HOUR;
      return this.now >= from && this.now < from + this.random.between(`blockedFor:${bin.id}:${h}`, 30, 90) * MINUTE;
    });
  }

  // ---- For the report ----

  results() {
    const waiting = [...this.bins.values()].filter((bin) => bin.needsSince !== null);
    const sorted = [...this.waits].sort((a, b) => a - b);
    const fills = this.trucks.flatMap((truck) => truck.fills);
    const mean = (list) => (list.length > 0 ? list.reduce((sum, value) => sum + value, 0) / list.length : null);
    return {
      collected: this.collected, collectedL: Math.round(this.collectedL),
      overflows: this.overflows.length, overflowBins: new Set(this.overflows.map((item) => item.binId)).size,
      overflowHours: round(this.overMinutes / 60), spilledL: Math.round(this.spilledL),
      waitMean: round(mean(sorted)), waitP90: round(sorted[Math.ceil(sorted.length * 0.9) - 1] ?? null), waitMax: round(sorted.at(-1) ?? null),
      stillWaiting: waiting.length, stillWaitingMax: round(Math.max(0, ...waiting.map((bin) => (this.now - bin.needsSince) / MINUTE))),
      km: round(this.trucks.reduce((sum, truck) => sum + truck.km, 0)),
      unloads: fills.length, fillMean: round(mean(fills)),
      trucks: this.trucks.map((truck) => ({
        id: truck.key, name: truck.name, km: round(truck.km), unloads: truck.fills.length, fillMean: round(mean(truck.fills)),
        fillMax: round(Math.max(0, ...truck.fills)), leftL: Math.round(truck.litres), capacityL: truck.capacityL,
      })),
    };
  }
}

const round = (value) => (value === null ? null : Math.round(value * 10) / 10);

// ---- Making it ----

function makeBins(random, count) {
  const total = AREAS.reduce((sum, [, , , , share]) => sum + share, 0);
  const made = AREAS.map(() => 0);
  return Array.from({ length: count }, (_, index) => {
    // The area that is furthest behind its share, so 10 dustbins are spread as well as 100.
    const behind = AREAS.map(([, , , , share], i) => (share / total) * (index + 1) - made[i]);
    const area = behind.indexOf(Math.max(...behind));
    made[area]++;
    const [name, latitude, longitude, kind] = AREAS[area];
    const id = `B${String(index + 1).padStart(3, "0")}`;
    const isLarge = ["market", "station"].includes(kind) && random.chance(`large:${id}`, 0.3);
    const sizeL = isLarge ? 660 : 240;
    return {
      id, location: `${name} ${made[area]}`, kind, wasteType: KINDS[kind].type, sizeL,
      latitude: round5(latitude + random.between(`lat:${id}`, -SPREAD, SPREAD)), longitude: round5(longitude + random.between(`lng:${id}`, -SPREAD, SPREAD)),
      litresPerHour: KINDS[kind].litres * (isLarge ? 2 : 1) * random.between(`rate:${id}`, 0.6, 1.5),
      litres: (sizeL * random.between(`start:${id}`, 5, 60)) / 100,
      pickups: 0, needsSince: null, isOver: false, last: null, slot: null, perMinute: 0,
    };
  });
}
const round5 = (value) => Math.round(value * 1e5) / 1e5;

// One truck and one driver each. A run of more than 8 hours has several shifts, so that somebody is always there.
function makeTrucks({ random, drivers, hours, startAt, depot, chances }) {
  const shifts = Math.min(drivers, Math.ceil(Math.min(hours, 24) / SHIFT_HOURS));
  return Array.from({ length: drivers }, (_, index) => {
    const key = `D${index + 1}`;
    const offset = (index % shifts) * SHIFT_HOURS * HOUR + random.between(`late:${key}`, 0, 8) * MINUTE;
    const events = (name, make) => Array.from({ length: Math.ceil(hours) }, (_, h) => h)
      .filter((h) => random.chance(`${name}:${key}:${h}`, chances[name]))
      .map((h) => make(h, startAt + (h + random.of(`${name}At:${key}:${h}`)) * HOUR));
    return {
      key, name: `${NAMES[index % NAMES.length]} Bot ${index + 1}`, plate: `SIM-${String(index + 1).padStart(2, "0")}`,
      type: index % 3 === 2 ? "tipper" : "mini", capacityL: index % 3 === 2 ? 3000 : 2000,
      // One truck of each four may also take hazardous waste.
      accepts: index % 4 === 0 ? ["wet", "dry", "hazardous"] : ["wet", "dry"],
      latitude: depot.latitude, longitude: depot.longitude, litres: 0, km: 0, fills: [],
      // Every day at the same time.
      shifts: Array.from({ length: Math.ceil(hours / 24) }, (_, day) => startAt + day * 24 * HOUR + offset).map((from) => ({ from, to: from + SHIFT_HOURS * HOUR })),
      breakdowns: events("breakdown", (h, at) => ({ at, repairMs: random.between(`repair:${key}:${h}`, 30, 75) * MINUTE })),
      silences: events("offline", (h, at) => ({ at, ms: (random.chance(`short:${key}:${h}`, 0.5) ? random.between(`gap:${key}:${h}`, 0.5, 3) : random.between(`gap:${key}:${h}`, 3, 15)) * MINUTE })),
    };
  });
}
