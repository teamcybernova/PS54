// Distances, times and lines by road, from an OSRM server. Everything is kept in the database, so
// the same question is asked only once. If the server does not answer, straight lines are used and
// the answer says so (isRoad: false).
import { db, inTransaction } from "../database/db.js";
import { AVERAGE_KMH, DEPOT, OSRM_GAP_MS, OSRM_TIMEOUT_MS, OSRM_URL, OSRM_WAIT_SECONDS, ROADS_KEEP_DAYS } from "../config.js";
import { distanceKm } from "../../frontend/src/services/collectionOrder.js";
import { isPoint } from "../../frontend/src/services/planRoute.js";

const MAX_TABLE = 100; // places in one question, the limit of the public server
const now = () => new Date().toISOString();
const keyOf = ({ latitude, longitude }) => `${latitude.toFixed(4)},${longitude.toFixed(4)}`; // about 10 m
const lonLat = ({ latitude, longitude }) => `${longitude.toFixed(5)},${latitude.toFixed(5)}`;
const minutesFor = (km) => (km / AVERAGE_KMH) * 60;

// ---- Asking the server ----

let downUntil = 0;
let line = Promise.resolve(); // one question at a time, with a pause: the public server asks for that

function ask(path) {
  const answer = line.then(async () => {
    if (!OSRM_URL || Date.now() < downUntil) return null;
    try {
      const response = await fetch(OSRM_URL + path, { headers: { "User-Agent": "CivicLoop/1.0" }, signal: AbortSignal.timeout(OSRM_TIMEOUT_MS) });
      const data = await response.json();
      if (data.code === "Ok") return data;
      if (response.status < 500 && data.code) return null; // it works, but knows no road here
      throw new Error(`status ${response.status}`);
    } catch (error) {
      console.error(`The road server did not answer (${error.message}). Using straight lines for ${OSRM_WAIT_SECONDS} seconds.`);
      downUntil = Date.now() + OSRM_WAIT_SECONDS * 1000;
      return null;
    }
  });
  line = answer.then(() => new Promise((resolve) => setTimeout(resolve, OSRM_GAP_MS)));
  return answer;
}

// ---- One leg, for planning ----

// Never waits: planning happens inside a database transaction. loadLegs fills the cache before.
export function travel(from, to) {
  const saved = db.prepare("SELECT km, minutes FROM roadLegs WHERE fromKey = ? AND toKey = ?").get(keyOf(from), keyOf(to));
  if (saved) return { ...saved, isRoad: true };
  const km = distanceKm(from, to);
  return { km, minutes: minutesFor(km), isRoad: false };
}

// Asks for all distances between the depot and the dustbins at once, if one is missing.
let loading = false;
export async function loadLegs() {
  if (loading || !OSRM_URL || Date.now() < downUntil) return;
  const bins = db.prepare("SELECT latitude, longitude FROM bins ORDER BY id").all().filter(isPoint);
  const places = [...new Map([DEPOT, ...bins].map((place) => [keyOf(place), place])).values()].slice(0, MAX_TABLE);
  const known = new Set(db.prepare("SELECT fromKey || '>' || toKey AS leg FROM roadLegs").all().map((row) => row.leg));
  const isMissing = places.some((a) => places.some((b) => a !== b && !known.has(`${keyOf(a)}>${keyOf(b)}`)));
  if (!isMissing || places.length < 2) return;

  loading = true;
  try {
    const data = await ask(`/table/v1/driving/${places.map(lonLat).join(";")}?annotations=distance,duration`);
    if (!data) return;
    const save = db.prepare("INSERT OR REPLACE INTO roadLegs (fromKey, toKey, km, minutes, at) VALUES (?, ?, ?, ?, ?)");
    inTransaction(() => {
      places.forEach((a, i) => places.forEach((b, j) => {
        const [metres, seconds] = [data.distances[i][j], data.durations[i][j]];
        // No road between them: remember the estimate, so the question is not repeated all the time.
        const km = metres === null ? distanceKm(a, b) : metres / 1000;
        if (i !== j) save.run(keyOf(a), keyOf(b), km, seconds === null ? minutesFor(km) : seconds / 60, now());
      }));
    });
  } finally {
    loading = false;
  }
}

// ---- A whole route, for the map ----

const asking = new Map(); // the same question at the same time is asked once

// points: in visit order. Returns { isRoad, km, minutes, line: [[latitude, longitude], ...] }.
export async function getRoute(points) {
  const key = points.map(keyOf).join(";");
  const saved = db.prepare("SELECT km, minutes, line FROM roadRoutes WHERE key = ?").get(key);
  if (saved) return { isRoad: true, km: saved.km, minutes: saved.minutes, line: JSON.parse(saved.line) };
  if (!asking.has(key)) asking.set(key, askRoute(key, points).finally(() => asking.delete(key)));
  return asking.get(key);
}

async function askRoute(key, points) {
  const data = await ask(`/route/v1/driving/${points.map(lonLat).join(";")}?overview=full&geometries=geojson`);
  const round = (value) => Math.round(value * 10) / 10;
  if (!data) {
    const km = points.slice(1).reduce((sum, point, i) => sum + distanceKm(points[i], point), 0);
    return { isRoad: false, km: round(km), minutes: Math.round(minutesFor(km)), line: points.map((p) => [p.latitude, p.longitude]) };
  }
  const [{ distance, duration, geometry }] = data.routes;
  const route = { km: round(distance / 1000), minutes: Math.round(duration / 60), line: geometry.coordinates.map(([lon, lat]) => [lat, lon]) };
  db.prepare("INSERT OR REPLACE INTO roadRoutes (key, km, minutes, line, at) VALUES (?, ?, ?, ?, ?)")
    .run(key, route.km, route.minutes, JSON.stringify(route.line), now());
  return { isRoad: true, ...route };
}

export function removeOldRoads() {
  const limit = new Date(Date.now() - ROADS_KEEP_DAYS * 86_400_000).toISOString();
  db.prepare("DELETE FROM roadLegs WHERE at < ?").run(limit);
  db.prepare("DELETE FROM roadRoutes WHERE at < ?").run(limit);
}
