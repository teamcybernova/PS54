// Random numbers that a seed decides. Each number has a name, for example "breakdown:D1:3". It does not depend on
// what was asked before, so the fixed route meets the same breakdowns and blocked roads as the real app.
function hash(text) {
  let value = 2166136261;
  for (let i = 0; i < text.length; i++) value = Math.imul(value ^ text.charCodeAt(i), 16777619);
  return value >>> 0;
}

// mulberry32: short, fast and good enough for a simulation.
function generator(state) {
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createRandom(seed) {
  const stream = (name) => generator(hash(`${seed}|${name}`));
  const of = (name) => stream(name)();
  return {
    stream, // () => the next number of a row, from 0 to 1
    of,
    between: (name, min, max) => min + of(name) * (max - min),
    chance: (name, probability) => of(name) < probability,
    uuid(name) {
      const next = stream(name);
      return "xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx".replace(/x/g, () => Math.floor(next() * 16).toString(16));
    },
  };
}
