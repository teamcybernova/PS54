// When will each dustbin be full? The average rise of the last hours, from the reading history.
import { db } from "../database/db.js";
import { PREDICT_HOURS, PREDICT_MIN_STEPS, PREDICT_MIN_MINUTES, PREDICT_MAX_GAP_MINUTES, PREDICT_PICKUP_DROP, FAST_USUAL_STEPS, FAST_USUAL_MINUTES, FAST_MIN_STEPS } from "../config.js";

// One step is the time between two readings that follow each other. Left out are:
// a fall of more than PREDICT_PICKUP_DROP points (a pickup), steps that began at 100% (it cannot
// rise further), long pauses, and levels that were typed or added with a demo button.
const speeds = db.prepare(`
  WITH steps AS (
    SELECT binId, source, level - LAG(level) OVER w AS rise, LAG(level) OVER w AS before, LAG(source) OVER w AS sourceBefore,
           (julianday(at) - julianday(LAG(at) OVER w)) * 1440 AS minutes
    FROM readings WHERE accepted = 1 AND at >= :since
    WINDOW w AS (PARTITION BY binId ORDER BY number)
  )
  SELECT binId, COUNT(*) AS steps, SUM(rise) AS rise, SUM(minutes) AS minutes FROM steps
  WHERE source = CASE WHEN binId IN (SELECT binId FROM devices) THEN 'sensor' ELSE 'simulated' END
    AND sourceBefore IN (source, 'manual', 'demo')
    AND rise >= :drop AND before < 100 AND minutes > 0 AND minutes <= :gap
  GROUP BY binId`);

// [{ binId, steps, rise: points, minutes }] of every dustbin since a time.
export const measureRises = (since) => speeds.all({ since, drop: -PREDICT_PICKUP_DROP, gap: PREDICT_MAX_GAP_MINUTES });

// { binId: points per minute }. A dustbin without enough data is not in it.
export function getSpeeds() {
  const rows = measureRises(new Date(Date.now() - PREDICT_HOURS * 3_600_000).toISOString());
  return Object.fromEntries(rows
    .filter(({ steps, rise, minutes }) => steps >= PREDICT_MIN_STEPS && minutes >= PREDICT_MIN_MINUTES - 0.01 && rise > 0)
    .map(({ binId, rise, minutes }) => [binId, rise / minutes]));
}

// How much faster this dustbin fills since a time than before it: { rise, times }, or null without enough data.
// A real sensor: points per minute. A simulated one: points per update, because the handler can change the
// time between two updates, and that is not a faster dustbin.
const halves = db.prepare(`
  WITH steps AS (
    SELECT at, source, level - LAG(level) OVER w AS rise, LAG(level) OVER w AS before, LAG(source) OVER w AS sourceBefore,
           (julianday(at) - julianday(LAG(at) OVER w)) * 1440 AS minutes
    FROM readings WHERE binId = :id AND accepted = 1 AND at >= :from
    WINDOW w AS (ORDER BY number)
  )
  SELECT at >= :since AS isNew, COUNT(*) AS steps, SUM(rise) AS rise, SUM(minutes) AS minutes FROM steps
  WHERE source = :source AND sourceBefore = :source AND rise >= :drop AND before < 100 AND minutes > 0 AND minutes <= :gap
    AND (source = 'sensor' OR rise > 0)
  GROUP BY isNew`);

export function compareSpeed(binId, since) {
  const source = db.prepare("SELECT 1 FROM devices WHERE binId = ?").get(binId) ? "sensor" : "simulated";
  const from = new Date(Date.parse(since) - PREDICT_HOURS * 3_600_000).toISOString();
  const rows = halves.all({ id: binId, from, since, source, drop: -PREDICT_PICKUP_DROP, gap: PREDICT_MAX_GAP_MINUTES });
  const [usual, recent] = [0, 1].map((isNew) => rows.find((row) => row.isNew === isNew));
  if (!usual || !recent || usual.steps < FAST_USUAL_STEPS || recent.steps < FAST_MIN_STEPS) return null;
  if (source === "sensor" && (usual.minutes < FAST_USUAL_MINUTES || recent.minutes < PREDICT_MIN_MINUTES)) return null;
  const speed = ({ rise, steps, minutes }) => Math.max(0, rise) / (source === "sensor" ? minutes : steps);
  return { rise: recent.rise, times: speed(recent) / speed(usual) }; // Infinity: it never filled before
}

// fullAt is null when there is not enough data.
export function describePrediction(bin, speeds) {
  const speed = speeds[bin.id];
  if (!speed) return { fullAt: null, fillPerHour: null };
  return {
    fullAt: new Date(Date.now() + ((100 - bin.fillPercentage) / speed) * 60_000).toISOString(),
    fillPerHour: Math.round(speed * 600) / 10,
  };
}

// The level in some minutes, or the level now if there is no prediction.
export const predictLevel = (bin, minutes, speeds = getSpeeds()) =>
  Math.min(100, Math.round((bin.fillPercentage + (speeds[bin.id] ?? 0) * minutes) * 10) / 10);
