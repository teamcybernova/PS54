// npm run simulate -- --hours 8 --speed 60 --drivers 5 --bins 100
// Ends with code 1 when a rule was broken or something failed.
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { HELP, readOptions } from "./options.js";
import { writeReport } from "./report.js";

let options;
try {
  options = readOptions(process.argv.slice(2));
} catch (error) {
  console.error(`${error.message}\nAll options: npm run simulate -- --help`);
  process.exit(2);
}
if (options.help) {
  console.log(HELP);
  process.exit(0);
}

const realTimeout = globalThis.setTimeout; // the simulation replaces it
const write = console.error;
try {
  const { prepare } = await import("./simulation.js");
  console.log(`SIMULATION, seed ${options.seed}. Nothing real is touched. Preparing ${options.bins} dustbins and ${options.drivers} drivers...`);
  const simulation = await prepare(options);
  let page = null;
  if (options.hasPage) {
    const { startPage } = await import("./page.js");
    page = await startPage(simulation);
    console.log(`Watch it: http://localhost:${options.pagePort}`);
  }
  console.log(`${options.hours} simulated hours at speed ${options.speed === Infinity ? "max" : options.speed}${options.speed === Infinity ? "" : `: about ${Math.ceil((options.hours * 60) / options.speed)} minutes`}. Stop with Ctrl+C.`);

  const results = await simulation.run();
  const text = writeReport(results);
  mkdirSync(options.out, { recursive: true });
  const file = path.join(options.out, `seed-${options.seed.replace(/[^\w.-]/g, "_")}-${options.hours}h-${options.drivers}d-${options.bins}b`);
  writeFileSync(`${file}.json`, JSON.stringify(results, null, 2));
  writeFileSync(`${file}.md`, text);
  writeFileSync(`${file}.log`, simulation.entries.map(({ at, kind, text: line }) => `[SIMULATED] ${new Date(at).toLocaleString("en-GB")} ${kind.padEnd(9)} ${line}`).join("\n"));
  console.log(`\n${text}\nSaved: ${file}.md, .json (all numbers) and .log (every event)`);

  if (page) await new Promise((resolve) => realTimeout(resolve, 2500)); // the open page gets the last numbers and keeps them
  const { twoDrivers, overCapacity, noReading } = results.checks;
  process.exit(twoDrivers.length + overCapacity.length + noReading.length + results.errors.length > 0 ? 1 : 0);
} catch (error) {
  write(error);
  process.exit(1);
}
