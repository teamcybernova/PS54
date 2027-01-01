// What can be chosen on the command line.
import { parseArgs } from "node:util";
import path from "node:path";

const number = (value, help, min, max, whole = false) => ({ value, help, min, max, whole });

export const NUMBERS = {
  hours: number(8, "simulated hours", 0.1, 72),
  speed: number(60, "simulated minutes in one real minute, or max", 1, 3600),
  drivers: number(5, "drivers, each with a truck", 1, 50, true),
  bins: number(100, "dustbins", 1, 500, true),
  port: number(5600, "port of the simulated backend", 1024, 65535, true),
  "page-port": number(5601, "port of the page to watch", 1024, 65535, true),
  "reading-seconds": number(60, "time between two readings of a sensor", 5, 170, true),
  "handler-minutes": number(3, "how long the handler needs to react, on average", 0, 60),
};
export const CHANCES = {
  breakdown: number(0.04, "a truck breaks down, per driver and hour", 0, 1),
  offline: number(0.15, "a phone loses its connection, per driver and hour", 0, 1),
  blocked: number(0.02, "the road to a dustbin is blocked, per dustbin and hour", 0, 1),
  sensor: number(0.01, "a sensor fails, per dustbin and hour", 0, 1),
  partial: number(0.06, "a dustbin is not emptied completely, per collection", 0, 1),
  report: number(0.3, "somebody reports an overflowing dustbin, per dustbin and hour", 0, 1),
};

const REAL_PORTS = [5000, 5173, 4173]; // the real backend and website

export const HELP = `A simulated working day for CivicLoop, with bots. Nothing real is touched.

  npm run simulate -- --hours 8 --speed 60 --drivers 5 --bins 100 --seed demo

${Object.entries(NUMBERS).map(([name, { value, help }]) => `  --${name.padEnd(17)}${help} (${value})`).join("\n")}
  --seed             any text. The same seed gives the same run (a new one each time)
  --start            when the simulated day begins (2027-01-04T06:00)
  --no-page          no page to watch
  --no-compare       no comparison with a fixed daily route
  --out              folder for the report (simulator/reports)

Chances, from 0 (never) to 1 (always):
${Object.entries(CHANCES).map(([name, { value, help }]) => `  --${name.padEnd(17)}${help} (${value})`).join("\n")}
`;

function read(name, text, { value, min, max, whole }) {
  if (text === undefined) return value;
  if (name === "speed" && text === "max") return Infinity;
  const result = text.trim() === "" ? NaN : Number(text);
  if (!(result >= min && result <= max) || (whole && !Number.isInteger(result))) {
    throw new Error(`--${name} must be a ${whole ? "whole " : ""}number from ${min} to ${max}${name === "speed" ? ", or max" : ""}.`);
  }
  return result;
}

// Throws an error with a clear message when something is wrong.
export function readOptions(args) {
  const texts = [...Object.keys(NUMBERS), ...Object.keys(CHANCES), "seed", "start", "out"];
  const { values } = parseArgs({
    args, strict: true,
    options: { ...Object.fromEntries(texts.map((name) => [name, { type: "string" }])), help: { type: "boolean" }, "no-page": { type: "boolean" }, "no-compare": { type: "boolean" } },
  });
  const readAll = (rules) => Object.fromEntries(Object.entries(rules).map(([name, rule]) => [name, read(name, values[name], rule)]));
  const { "page-port": pagePort, "reading-seconds": readingSeconds, "handler-minutes": handlerMinutes, ...numbers } = readAll(NUMBERS);

  for (const port of [numbers.port, pagePort]) if (REAL_PORTS.includes(port)) throw new Error(`Port ${port} belongs to the real app. Choose another one.`);
  if (numbers.port === pagePort) throw new Error("--port and --page-port must be different.");
  const startAt = Date.parse(values.start ?? "2027-01-04T06:00");
  if (Number.isNaN(startAt)) throw new Error("--start must look like 2027-01-04T06:00.");
  return {
    ...numbers, pagePort, readingSeconds, handlerMinutes, startAt, chances: readAll(CHANCES),
    seed: values.seed ?? String(Math.floor(Math.random() * 1e6)),
    hasPage: !values["no-page"], hasCompare: !values["no-compare"], help: values.help === true,
    out: path.resolve(values.out ?? path.join(import.meta.dirname, "reports")),
  };
}
