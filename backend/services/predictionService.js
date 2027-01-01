// When will each dustbin be full? The average rise of the last hours, from the reading history.
import { db } from "../database/db.js";
import { PREDICT_HOURS, PREDICT_MIN_STEPS, PREDICT_MIN_MINUTES, PREDICT_MAX_GAP_MINUTES, PREDICT_PICKUP_DROP, PREDICT_GROWTH, PREDICT_KEEP_MINUTES, FAST_USUAL_STEPS, FAST_USUAL_MINUTES, FAST_MIN_STEPS } from "../config.js";

// One step is the time between two readings that follow each other. Left out are:
// a fall of more than PREDICT_PICKUP_DROP points (a pickup), steps that began at 100% (it cannot
// rise further), long pauses, and levels that were typed or added with a demo button.
const risesSql = (where) => `
  WITH steps AS (
    SELECT binId, source, level - LAG(level) OVER w AS rise, LAG(level) OVER w AS before, LAG(source) OVER w AS sourceBefore,
           (julianday(at) - julianday(LAG(at) OVER w)) * 1440 AS minutes
    FROM readings WHERE ${where} AND accepted = 1 AND at >= :since
    WINDOW w AS (PARTITION BY binId ORDER BY number)
  )
  SELECT binId, COUNT(*) AS steps, SUM(rise) AS rise, SUM(minutes) AS minutes FROM steps
  WHERE source = CASE WHEN binId IN (SELECT binId FROM devices) THEN 'sensor' ELSE 'simulated' END
    AND sourceBefore IN (source, 'manual', 'demo')
    AND rise >= :drop AND before < 100 AND minutes > 0 AND minutes <= :gap
  GROUP BY binId`;
const risesOfAll = db.prepare(risesSql("1"));
const risesOfOne = db.prepare(risesSql("binId = :id"));
const limits = { drop: -PREDICT_PICKUP_DROP, gap: PREDICT_MAX_GAP_MINUTES };

// [{ binId, steps, rise: points, minutes }] of every dustbin since a time.
export const measureRises = (since) => risesOfAll.all({ since, ...limits });

// One day of a real sensor is thousands of readings, and the speed is needed for every plan. It is an average of
// that day, so it is worked out again only when the history has grown by PREDICT_GROWTH or after PREDICT_KEEP_MINUTES.
// With a short history that is after every reading.
const known = new Map(); // binId -> { speed, last: the newest reading that counted, grow: so many more, until }
const ends = db.prepare("SELECT (SELECT MIN(number) FROM readings WHERE binId = :id) AS first, (SELECT MAX(number) FROM readings WHERE binId = :id) AS last");
const newer = db.prepare("SELECT COUNT(*) AS n FROM (SELECT 1 FROM readings WHERE binId = ? AND number > ? LIMIT ?)");

// Points per minute, or undefined without enough data.
export function speedOf(binId) {
  const { first, last } = ends.get({ id: binId });
  if (last === null) return known.delete(binId), undefined;
  const old = known.get(binId);
  const isSame = old && first <= old.last && last >= old.last; // not a new dustbin with an old name
  if (isSame && Date.now() < old.until && (last === old.last || newer.get(binId, old.last, old.grow).n < old.grow)) return old.speed;

  const { steps, rise, minutes } = risesOfOne.get({ id: binId, since: new Date(Date.now() - PREDICT_HOURS * 3_600_000).toISOString(), ...limits }) ?? { steps: 0 };
  const isEnough = steps >= PREDICT_MIN_STEPS && minutes >= PREDICT_MIN_MINUTES - 0.01 && rise > 0;
  const speed = isEnough ? rise / minutes : undefined;
  known.set(binId, { speed, last, grow: Math.max(1, Math.floor(steps * PREDICT_GROWTH)), until: Date.now() + PREDICT_KEEP_MINUTES * 60_000 });
  return speed;
}

// { binId: points per minute }. A dustbin without enough data is not in it.
export const getSpeeds = () =>
  Object.fromEntries(db.prepare("SELECT id FROM bins").all().map(({ id }) => [id, speedOf(id)]).filter(([, speed]) => speed));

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

// minRise: with a smaller rise the answer is null too. Most readings end there, without a look at the whole day.
export function compareSpeed(binId, since, minRise) {
  const source = db.prepare("SELECT 1 FROM devices WHERE binId = ?").get(binId) ? "sensor" : "simulated";
  const measure = (minutesBefore) => {
    const from = new Date(Date.parse(since) - minutesBefore * 60_000).toISOString();
    return halves.all({ id: binId, from, since, source, ...limits });
  };
  const recent = measure(PREDICT_MAX_GAP_MINUTES).find((row) => row.isNew === 1); // a step is never longer than this
  if (!recent || recent.steps < FAST_MIN_STEPS || recent.rise < minRise) return null;
  const usual = measure(PREDICT_HOURS * 60).find((row) => row.isNew === 0);
  if (!usual || usual.steps < FAST_USUAL_STEPS) return null;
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
export const predictLevel = (bin, minutes, speed = speedOf(bin.id)) =>
  Math.min(100, Math.round((bin.fillPercentage + (speed ?? 0) * minutes) * 10) / 10);
