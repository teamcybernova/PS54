// When will each dustbin be full? The average rise of the last hours, from the reading history.
import { db } from "../database/db.js";
import { PREDICT_HOURS, PREDICT_MIN_STEPS, PREDICT_MIN_MINUTES, PREDICT_MAX_GAP_MINUTES, PREDICT_PICKUP_DROP } from "../config.js";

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

// { binId: points per minute }. A dustbin without enough data is not in it.
export function getSpeeds() {
  const rows = speeds.all({ since: new Date(Date.now() - PREDICT_HOURS * 3_600_000).toISOString(), drop: -PREDICT_PICKUP_DROP, gap: PREDICT_MAX_GAP_MINUTES });
  return Object.fromEntries(rows
    .filter(({ steps, rise, minutes }) => steps >= PREDICT_MIN_STEPS && minutes >= PREDICT_MIN_MINUTES - 0.01 && rise > 0)
    .map(({ binId, rise, minutes }) => [binId, rise / minutes]));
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
