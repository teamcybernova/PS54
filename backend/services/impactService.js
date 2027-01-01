// The impact dashboard: what the dynamic routes saved, and how often dustbins overflowed. Only saved history
// is used: stops that drivers completed and sensor readings that were accepted.
import { db } from "../database/db.js";
import { IMPACT_MIN_DAYS, IMPACT_MIN_STOPS, OVERFLOW_AT, OVERFLOW_ENDS_BELOW } from "../config.js";
import { dayOf, getSavings, measureDriving, round, startOfPeriod } from "./reportService.js";
import { getSetting } from "./settingsService.js";

// Each time a dustbin reached OVERFLOW_AT. The levels just below it are left out, so a level that goes up
// and down around the limit is one incident and not many.
export const getOverflows = (since) =>
  db.prepare(
    `SELECT binId, at FROM (
       SELECT binId, level, at, LAG(level) OVER (PARTITION BY binId ORDER BY number) AS before FROM readings
       WHERE accepted = 1 AND (level >= :limit OR level < :end))
     WHERE level >= :limit AND (before IS NULL OR before < :end) AND at >= :since ORDER BY at`
  ).all({ limit: OVERFLOW_AT, end: OVERFLOW_ENDS_BELOW, since: since.toISOString() });

// At least one dustbin without a real sensor.
export const hasSimulatedBins = () => Boolean(db.prepare("SELECT 1 FROM bins WHERE id NOT IN (SELECT binId FROM devices)").get());

// days: 1 (today), 7 or 30. data: "none", "limited" or "ok".
export function getImpact(days) {
  const driving = measureDriving(days);
  const savings = getSavings(days, driving);
  const overflows = getOverflows(startOfPeriod(days));

  const isLimited = driving.activeDays.length < Math.min(days, IMPACT_MIN_DAYS) || driving.stops < IMPACT_MIN_STOPS;
  const co2PerLitre = getSetting("co2PerLitre");
  const co2 = (km) => round((km / savings.kmPerLitre) * co2PerLitre);

  const perDay = Array.from({ length: days }, (_, index) => {
    const date = startOfPeriod(days);
    date.setDate(date.getDate() + index);
    const day = dayOf(date);
    return {
      date: day, dynamicKm: round(driving.driven[day] ?? 0),
      fixedKm: driving.activeDays.includes(day) ? driving.fixedKmPerDay : 0,
      overflows: overflows.filter((item) => dayOf(item.at) === day).length,
    };
  });
  return {
    ...savings, co2PerLitre, dynamicCo2: co2(savings.dynamicKm), fixedCo2: co2(savings.fixedKm), savedCo2: co2(savings.savedKm),
    stops: driving.stops, data: driving.stops === 0 ? "none" : isLimited ? "limited" : "ok",
    hasToday: driving.activeDays.includes(dayOf(Date.now())),
    overflows: overflows.length, overflowAt: OVERFLOW_AT, isSimulated: hasSimulatedBins(), perDay,
  };
}
