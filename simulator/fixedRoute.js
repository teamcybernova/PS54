// THE OLD WAY, to compare with: every truck drives the same round once a day and stops at every dustbin, full or
// not. The same world, trucks, shifts, breakdowns, blocked roads and driving speed as in the simulation of the
// app, but the app itself is not used: it has no fixed routes.
import { orderStops } from "../frontend/src/services/planRoute.js";
import { MINUTE } from "./world.js";

const STEP_MS = 10_000;
const MAX_SHARE = 0.9; // the trucks are filled as far as in the app

// Neighbouring dustbins for each truck: sorted by the direction from the depot and cut into equal parts.
export function makeRounds(world) {
  const direction = (bin) => Math.atan2(bin.latitude - world.depot.latitude, bin.longitude - world.depot.longitude);
  const bins = [...world.bins.values()].sort((a, b) => direction(a) - direction(b));
  const rounds = new Map(world.trucks.map((truck) => [truck, []]));
  const most = Math.ceil(bins.length / world.trucks.length);
  const give = (bin, trucks) => {
    const free = trucks.filter((truck) => truck.accepts.includes(bin.wasteType));
    rounds.get(free.find((truck) => rounds.get(truck).length < most) ?? free[0])?.push(bin);
  };
  // Hazardous waste first: few trucks may take it.
  for (const bin of bins.filter((item) => item.wasteType === "hazardous")) give(bin, world.trucks);
  for (const bin of bins.filter((item) => item.wasteType !== "hazardous")) give(bin, world.trucks);
  for (const [truck, mine] of rounds) rounds.set(truck, orderStops(world.depot, mine, world.depot));
  return rounds;
}

export function runFixedRoute(world) {
  const rounds = makeRounds(world);
  const drivers = world.trucks.map((truck) => ({ truck, round: rounds.get(truck), shifts: [...truck.shifts], breakdowns: [...truck.breakdowns], left: [], phase: "off", until: 0, skipped: 0 }));
  for (let now = world.startAt + STEP_MS; now <= world.endAt; now += STEP_MS) {
    world.advance(now);
    for (const driver of drivers) step(driver, world, now);
  }
  return { ...world.results(), skipped: drivers.reduce((sum, driver) => sum + driver.skipped, 0) };
}

function step(driver, world, now) {
  const { truck } = driver;
  if (driver.phase === "off") {
    if (!driver.shifts[0] || now < driver.shifts[0].from) return;
    driver.end = driver.shifts.shift().to;
    driver.left = [...driver.round];
    driver.phase = "driving";
  }
  while (driver.breakdowns[0]?.at <= now) driver.repairedAt = now + driver.breakdowns.shift().repairMs; // while off: no effect, it is over before
  if (now < driver.repairedAt) return;

  if (driver.phase === "serving") {
    if (now < driver.until) return;
    const [bin] = driver.left;
    if (world.pickUp(truck, bin)) driver.left.shift();
    driver.phase = "driving";
    return;
  }
  if (driver.phase === "unloading") {
    if (now < driver.until) return;
    world.unload(truck);
    driver.phase = "driving";
    return;
  }
  const isOver = now + (world.kmTo(truck, world.depot) / 13) * 60 * MINUTE + 22 * MINUTE >= driver.end;
  if (isOver) { driver.skipped += driver.left.length; driver.left = []; }
  const [next] = driver.left;
  const isFull = next && truck.litres + next.litres > truck.capacityL * MAX_SHARE;
  if (!next || isFull) {
    if (!world.drive(truck, world.depot, STEP_MS)) return;
    if (truck.litres > 0) { driver.phase = "unloading"; driver.until = now + world.unloadMs(truck); }
    else if (!next) driver.phase = "off"; // the round is finished
    return;
  }
  if (!world.drive(truck, next, STEP_MS)) return;
  if (world.isBlocked(next)) { driver.left.shift(); driver.skipped++; return; } // tomorrow again
  driver.phase = "serving";
  driver.until = now + world.serviceMs(next);
}
