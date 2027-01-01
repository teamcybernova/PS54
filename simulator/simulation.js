// Puts everything together: the backend, the world, the bots, the checks and the report. One simulation per process,
// because the backend has one database.
import { Api } from "./api.js";
import { startBackend } from "./backend.js";
import { Checks } from "./checks.js";
import { Citizens, STEP_MS as CITIZEN_MS } from "./citizens.js";
import { SimClock } from "./clock.js";
import { DriverBot, STEP_MS as DRIVER_MS } from "./driverBot.js";
import { runFixedRoute } from "./fixedRoute.js";
import { HandlerBot, STEP_MS as HANDLER_MS } from "./handlerBot.js";
import { createRandom } from "./random.js";
import { DISTANCES, Sensors } from "./sensors.js";
import { HOUR, MINUTE, World } from "./world.js";

const LOG_SIZE = 50_000;

export async function prepare(options) {
  const { seed, startAt, hours, speed, chances, port } = options;
  const errors = []; // mistakes of the backend or of a bot. Refusals are not mistakes.
  const entries = [];
  const counts = {};
  const clock = new SimClock({ startAt, speed, onError: (error) => note("error", `A bot failed: ${error.stack}`) });
  function note(kind, text) {
    counts[kind] = (counts[kind] ?? 0) + 1;
    if (kind === "error") errors.push({ at: clock.now, text });
    entries.push({ number: (entries.at(-1)?.number ?? 0) + 1, at: clock.now, kind, text });
    if (entries.length > LOG_SIZE) entries.shift();
  }

  const random = createRandom(seed);
  const { dbFile, handler, config } = await startBackend({ clock, port, onProblem: (text) => note("error", `The backend wrote: ${text}`) });
  const depot = config.DEPOT;
  const makeWorld = () => new World({ random, startAt, hours, bins: options.bins, drivers: options.drivers, chances, depot });
  const world = makeWorld();
  const api = new Api({ port, clock });
  const call = await api.login(handler.username, handler.password, "handler");

  const { keys, drivers } = await setUp(call, world, random);
  const sensors = new Sensors({ api, clock, world, random, chances, readingSeconds: options.readingSeconds, log: note });
  const bots = [];
  for (const { id, username, password, truck } of drivers) {
    bots.push(new DriverBot({ id, truck, call: await api.login(username, password, "driver"), clock, world, random, sensors, depot, log: note }));
  }
  const checks = new Checks({ dbFile, clock, world, log: note });
  const handlerBot = new HandlerBot({ call, clock, world, random, sensors, drivers: bots, minutes: options.handlerMinutes, log: note, onFleet: (fleet) => checks.look(fleet) });
  const citizens = new Citizens({ api, clock, world, random, chance: chances.report, log: note });

  sensors.start(keys);
  clock.every(MINUTE, () => world.advance(clock.now));
  // Not all in the same moment, like in real life.
  bots.forEach((bot, index) => clock.every(DRIVER_MS, () => bot.step(), 1000 + (index * DRIVER_MS) / bots.length));
  clock.every(HANDLER_MS, () => handlerBot.step(), 500);
  clock.every(CITIZEN_MS, () => citizens.step());

  const simulation = {
    options, clock, world, bots, handlerBot, citizens, sensors, checks, api, entries, counts, errors, depot, handler, dbFile,
    isFinished: false, results: null,
    async run() {
      const before = performance.now();
      await clock.run(startAt + hours * HOUR);
      world.advance(clock.now);
      const { data } = await call("GET", "/fleet"); // the last look
      checks.look(data);
      const fixed = options.hasCompare ? runFixedRoute(makeWorld()) : null;
      simulation.results = collect(simulation, fixed, (performance.now() - before) / 1000);
      simulation.isFinished = true;
      checks.close();
      api.close();
      return simulation.results;
    },
  };
  return simulation;
}

// The sample data goes, and the invented city comes. Everything through the API, as the handler would do it.
async function setUp(call, world, random) {
  const must = async (...request) => {
    const { code, data } = await call(...request);
    if (code >= 400) throw new Error(`The preparation failed at ${request[0]} ${request[1]}: ${data.error}`);
    return data;
  };
  const old = await must("GET", "/fleet");
  for (const { id } of old.drivers) await must("DELETE", `/fleet/drivers/${id}`);
  for (const { id } of old.trucks) await must("DELETE", `/fleet/trucks/${id}`);
  for (const { id } of await must("GET", "/bins")) await must("DELETE", `/bins/${id}`);

  const keys = {};
  for (const bin of world.bins.values()) {
    const { id, location, latitude, longitude, sizeL, wasteType } = bin;
    await must("POST", "/bins", { id, location, latitude, longitude, sizeL, wasteType, fillPercentage: Math.round(world.level(bin)) });
    keys[id] = (await must("PUT", `/bins/${id}/sensor`, DISTANCES)).key;
  }
  const drivers = [];
  for (const truck of world.trucks) {
    const { plate, type, capacityL, accepts, name, key } = truck;
    const { id: truckId } = await must("POST", "/fleet/trucks", { plate, type, capacityL, accepts });
    const login = { username: `sim-${key.toLowerCase()}`, password: random.uuid(`password:${key}`) };
    const { id } = await must("POST", "/fleet/drivers", { name, truckId, placeId: "B001", ...login });
    drivers.push({ id, truck, ...login });
  }
  return { keys, drivers };
}

const sum = (list) => list.reduce((total, value) => total + value, 0);
const round = (value, digits = 1) => Math.round(value * 10 ** digits) / 10 ** digits;

function collect({ options, clock, world, bots, handlerBot, citizens, sensors, checks, api, counts, errors }, fixed, seconds) {
  const { seed, hours, drivers, bins, startAt, chances, readingSeconds, handlerMinutes } = options;
  const calls = [...api.calls].map(([name, { count, ms, max }]) => ({ name, count, meanMs: round(ms / count), maxMs: round(max) })).sort((a, b) => b.count * b.meanMs - a.count * a.meanMs);
  return {
    isSimulated: true,
    settings: { seed, hours, drivers, bins, start: new Date(startAt).toISOString(), chances, readingSeconds, handlerMinutes },
    app: world.results(), fixed,
    checks: {
      rounds: checks.rounds, ...checks.broken, verified: checks.verified, approved: checks.approved,
      verifiedButNotEmptied: checks.emptied.wrong, highestPlanPercent: round(checks.highestPlan * 100),
    },
    failedAssignments: {
      waitedLong: Object.fromEntries(checks.failed), refusedHandovers: handlerBot.refused.length, refusedSituations: new Set(handlerBot.refused.map((item) => item.alert)).size, notMovedAutomatically: checks.notMoved,
      takenWhileThere: sum(bots.map((bot) => bot.lost)),
    },
    handler: { decisions: handlerBot.decisions, meanMinutes: handlerBot.reactions.length > 0 ? round(sum(handlerBot.reactions) / handlerBot.reactions.length) : null },
    events: { ...counts, sensorFailures: sensors.failures, reports: citizens.reports },
    errors: [...errors, ...api.errors].sort((a, b) => a.at - b.at).map(({ at, text }) => ({ at: new Date(at).toISOString(), text })),
    refusals: Object.fromEntries([...api.refusals].sort()),
    // Depends on the computer, so it is not part of what a seed repeats.
    speed: { seconds: round(seconds), wanted: options.speed === Infinity ? "max" : options.speed, reached: round(clock.reachedSpeed), calls: sum(calls.map((item) => item.count)), slowest: calls.slice(0, 8) },
  };
}
