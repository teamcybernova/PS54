// Where dustbins fill fastest, from the saved readings. The steps that count are the same as for the
// prediction: no collections, no readings that were ignored as suspect, no levels that were typed in.
import { db } from "../database/db.js";
import { HOTSPOT_DAY_HOURS, HOTSPOT_MIN_HOURS, HOTSPOT_MIN_STEPS } from "../config.js";
import { getOverflows, hasSimulatedBins } from "./impactService.js";
import { measureRises } from "./predictionService.js";
import { dayOf, round, startOfPeriod } from "./reportService.js";

// What would help, from the time until an empty dustbin is full. With a daily round it must last a day.
export function suggest(hoursToFull) {
  if (hoursToFull >= HOTSPOT_DAY_HOURS) return "keep";
  return hoursToFull * 2 >= HOTSPOT_DAY_HOURS ? "bigger" : "extra"; // would one that is twice as big last a day?
}

// days: 7 or 30. An area is all dustbins with the same location name. The fastest area comes first, and areas
// without enough readings come last, with perHour null.
export function getHotspots(days) {
  const since = startOfPeriod(days);
  const rises = Object.fromEntries(measureRises(since.toISOString()).map((row) => [row.binId, row]));
  const overflows = getOverflows(since);
  const real = new Set(db.prepare("SELECT binId FROM devices").all().map((row) => row.binId));

  const groups = Object.groupBy(db.prepare("SELECT id, location, latitude, longitude FROM bins ORDER BY id").all(), (bin) => bin.location.trim().toLowerCase());
  const areas = Object.values(groups).map((bins) => {
    const known = bins.map((bin) => rises[bin.id]).filter((row) => row && row.steps >= HOTSPOT_MIN_STEPS && row.minutes >= HOTSPOT_MIN_HOURS * 60);
    const mean = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;
    const perHour = known.length > 0 ? Math.max(0, mean(known.map(({ rise, minutes }) => (rise / minutes) * 60))) : null;
    const hoursToFull = perHour > 0 ? 100 / perHour : null;
    return {
      location: bins[0].location, binIds: bins.map((bin) => bin.id),
      latitude: mean(bins.map((bin) => bin.latitude)), longitude: mean(bins.map((bin) => bin.longitude)),
      perHour: perHour === null ? null : round(perHour), hoursToFull: hoursToFull && round(hoursToFull),
      hours: Math.round(known.reduce((sum, row) => sum + row.minutes, 0) / 60),
      overflows: overflows.filter((item) => bins.some((bin) => bin.id === item.binId)).length,
      isSimulated: bins.some((bin) => !real.has(bin.id)),
      suggestion: perHour === null ? null : hoursToFull === null ? "keep" : suggest(hoursToFull),
    };
  }).sort((a, b) => (b.perHour ?? -1) - (a.perHour ?? -1) || a.location.localeCompare(b.location));

  const daysWithReadings = new Set(db.prepare("SELECT DISTINCT substr(at, 1, 13) AS hour FROM readings WHERE accepted = 1 AND at >= ?").all(since.toISOString()).map(({ hour }) => dayOf(`${hour}:00:00Z`))).size;
  return { days, daysWithReadings, isSimulated: hasSimulatedBins(), areas };
}
