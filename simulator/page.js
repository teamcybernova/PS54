// The page to watch a simulation, with pause and speed. It is a small server of its own, only for this computer, and
// separate from the website and the simulated backend.
import http from "node:http";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import path from "node:path";

const LEAFLET = path.join(import.meta.dirname, "..", "frontend", "node_modules", "leaflet", "dist"); // the map of the website
const FILES = {
  "/": [path.join(import.meta.dirname, "page.html"), "text/html; charset=utf-8"],
  "/leaflet.js": [path.join(LEAFLET, "leaflet.js"), "text/javascript"],
  "/leaflet.css": [path.join(LEAFLET, "leaflet.css"), "text/css"],
};
const SPEED = { min: 1, max: 3600 };
const LINES = 200; // of the event log in one answer

export function startPage(simulation) {
  const { options, clock } = simulation;
  const db = new DatabaseSync(simulation.dbFile, { readOnly: true });

  const server = http.createServer(async (request, response) => {
    const answer = (code, type, body) => response.writeHead(code, { "Content-Type": type, "Cache-Control": "no-store" }).end(body);
    const json = (code, data) => answer(code, "application/json", JSON.stringify(data));
    // Another website must not be able to control it.
    const { host, origin } = request.headers;
    if (!/^(localhost|127\.0\.0\.1):\d+$/.test(host ?? "") || (origin && origin !== `http://${host}`)) return json(403, { error: "Only from this computer." });

    const { pathname, searchParams } = new URL(request.url, "http://localhost");
    if (request.method === "GET" && pathname === "/state") return json(200, describe(simulation, db, Number(searchParams.get("after")) || 0));
    if (request.method === "POST" && pathname === "/control") {
      let text = "";
      for await (const part of request) if ((text += part).length > 1000) return json(413, { error: "Too long." });
      return control(text) ? json(200, { isPaused: clock.paused, speed: showSpeed(clock.speed) }) : json(400, { error: `Send isPaused (true or false) or speed (${SPEED.min} to ${SPEED.max}, or "max").` });
    }
    const file = request.method === "GET" && FILES[pathname];
    if (!file) return json(404, { error: "Not found." });
    try {
      answer(200, file[1], readFileSync(file[0]));
    } catch {
      json(404, { error: "Run npm install in the frontend folder to see the map." });
    }
  });

  function control(text) {
    let change;
    try { change = JSON.parse(text) ?? {}; } catch { return false; }
    const speed = change.speed === "max" ? Infinity : change.speed;
    const isSpeed = speed === Infinity || (typeof speed === "number" && speed >= SPEED.min && speed <= SPEED.max);
    if (speed !== undefined && !isSpeed) return false;
    if (speed !== undefined) clock.setSpeed(speed);
    if (typeof change.isPaused === "boolean" && change.isPaused !== clock.paused) change.isPaused ? clock.pause() : clock.resume();
    return speed !== undefined || typeof change.isPaused === "boolean";
  }

  return new Promise((resolve, reject) => {
    server.once("error", (error) => reject(error.code === "EADDRINUSE" ? new Error(`Port ${options.pagePort} is already in use. Choose another one with --page-port.`) : error));
    server.listen(options.pagePort, "127.0.0.1", () => resolve(server));
  });
}

const showSpeed = (speed) => (speed === Infinity ? "max" : speed);
const round = (value) => Math.round(value * 10) / 10;

// Everything on the page at this moment. after: the last line of the event log that the page has.
function describe({ options, clock, world, bots, handlerBot, checks, entries, errors, depot, results, isFinished }, db, after) {
  const known = new Map(db.prepare("SELECT bins.id, status, fillPercentage, driverId FROM bins LEFT JOIN assignments ON binId = bins.id").all().map((row) => [row.id, row]));
  const names = new Map(bots.map((bot) => [bot.id, bot.name]));
  const now = world.results();
  return {
    isSimulated: true, seed: options.seed, now: clock.now, startAt: clock.startAt, endAt: world.endAt, depot,
    speed: showSpeed(clock.speed), reached: round(clock.reachedSpeed), isPaused: clock.paused, isFinished,
    numbers: {
      collected: now.collected, overflows: now.overflows, waiting: now.stillWaiting, waitMean: now.waitMean, km: now.km, fillMean: now.fillMean,
      broken: Object.values(checks.broken).flat().length, errors: errors.length, refused: handlerBot.refused.length,
    },
    fixed: isFinished && results.fixed ? { collected: results.fixed.collected, overflows: results.fixed.overflows, waitMean: results.fixed.waitMean, km: results.fixed.km, fillMean: results.fixed.fillMean } : null,
    bins: [...world.bins.values()].map((bin) => ({
      id: bin.id, location: bin.location, latitude: bin.latitude, longitude: bin.longitude, wasteType: bin.wasteType,
      level: Math.round(world.level(bin)), appLevel: known.get(bin.id)?.fillPercentage ?? null, status: known.get(bin.id)?.status ?? null, driver: names.get(known.get(bin.id)?.driverId) ?? null,
    })),
    drivers: bots.map((bot) => ({
      id: bot.id, name: bot.name, latitude: bot.truck.latitude, longitude: bot.truck.longitude, phase: bot.phase, isSilent: bot.isSilent, next: bot.target?.id ?? null,
      litres: Math.round(bot.truck.litres), capacityL: bot.truck.capacityL, km: round(bot.truck.km),
    })),
    log: entries.filter((entry) => entry.number > after).slice(-LINES),
  };
}
