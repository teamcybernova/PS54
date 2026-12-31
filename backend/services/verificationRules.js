// THE VERIFICATION RULES. Plain functions without a database, so they can be tested on their own.
export const READINGS_NEEDED = 3;

const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

// baseline: the level before the pickup. levels: the new readings, newest first.
// Returns null while there are too few readings. "review" means: the handler decides.
export function judge({ baseline, levels }, { verifiedMax, partlyMax, minDrop }) {
  if (levels.length < READINGS_NEEDED) return null;
  const level = median(levels.slice(0, READINGS_NEEDED));
  if (level > partlyMax) return { state: "rejected", level, reason: "stillFull" };
  // Rounded, because 35.1 - 15.1 is not exactly 20 for a computer.
  if (Math.round((baseline - level) * 100) / 100 < minDrop) return { state: "review", level, reason: "smallDrop" };
  return { state: level <= verifiedMax ? "verified" : "partly", level, reason: null };
}
