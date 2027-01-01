// Counts requests, so that one visitor or device cannot send too many. Kept in memory only.
const counters = new Map(); // key -> { count, until }

// Counts one request. Returns false when there were already `max` of them in `minutes`.
export function withinLimit(key, max, minutes) {
  const found = counters.get(key);
  const entry = found && found.until > Date.now() ? found : { count: 0, until: Date.now() + minutes * 60_000 };
  if (entry.count >= max) return false;
  entry.count += 1;
  counters.set(key, entry);
  return true;
}

// Would one more be allowed? Does not count it.
export function isFree(key, max) {
  const found = counters.get(key);
  return !found || found.until <= Date.now() || found.count < max;
}

export function removeOldCounters() {
  for (const [key, { until }] of counters) if (until <= Date.now()) counters.delete(key);
}
