// The report as text. It is shown at the end and saved together with all numbers as JSON.

// What no simulation on one computer can show. The README has the same list with the reasons.
export const NOT_SIMULATED = [
  "Roads and traffic: trucks drive in straight lines at about 18 km/h. Real kilometres are longer.",
  "Real ESP32 boards, WiFi, batteries and strange echoes. The sensors only send numbers that fit.",
  "Real phones: GPS in streets, the camera, voices, Google Maps and apps that the phone puts to sleep.",
  "The website: the bots use its API, not its buttons, translations or alert sound.",
  "Real SMS, and people who do not read them.",
  "People: drivers who forget a button or break rules, and a handler who is away. The bots are always honest.",
  "Load from many users at the same moment: the calls come one after the other, so a seed can repeat a run.",
  "The fixed route is calculated by the simulator, not by the app. Nobody reacts to breakdowns in it.",
];

const show = (value, unit = "") => (value === null || value === undefined ? "-" : `${value}${unit}`);
const time = (minutes) => (minutes === null ? "-" : minutes >= 90 ? `${Math.round(minutes / 6) / 10} h` : `${Math.round(minutes)} min`);

const ROWS = [
  ["Collections", (r) => show(r.collected)],
  ["Litres collected", (r) => show(r.collectedL, " L")],
  ["Overflows (95% or more)", (r) => show(r.overflows)],
  ["Hours that dustbins overflowed", (r) => show(r.overflowHours, " h")],
  ["Waste beside the dustbins", (r) => show(r.spilledL, " L")],
  ["Waiting time, mean", (r) => time(r.waitMean)],
  ["Waiting time, 9 of 10 within", (r) => time(r.waitP90)],
  ["Waiting time, longest", (r) => time(r.waitMax)],
  ["Still waiting at the end", (r) => show(r.stillWaiting)],
  ["  the longest of them", (r) => (r.stillWaiting > 0 ? time(r.stillWaitingMax) : "-")],
  ["Kilometres, all trucks", (r) => show(r.km, " km")],
  ["Litres per kilometre", (r) => (r.km > 0 ? show(Math.round(r.collectedL / r.km), " L") : "-")],
  ["Unloadings", (r) => show(r.unloads)],
  ["Truck fill when unloading", (r) => show(r.fillMean, "%")],
];

function table(head, rows) {
  const widths = head.map((text, i) => Math.max(text.length, ...rows.map((row) => row[i].length)));
  const line = (row) => `| ${row.map((cell, i) => (i === 0 ? cell.padEnd(widths[i]) : cell.padStart(widths[i]))).join(" | ")} |`;
  return [line(head), `|${widths.map((width, i) => (i === 0 ? "-".repeat(width + 2) : `${"-".repeat(width + 1)}:`)).join("|")}|`, ...rows.map(line)].join("\n");
}

const counted = (object) => Object.entries(object).map(([name, n]) => `${name} ${n}`).join(", ") || "none";

export function writeReport(results) {
  const { settings, app, fixed, checks, failedAssignments: failed, handler, events, errors, refusals, speed } = results;
  const rule = (name, broken) => `- ${broken.length === 0 ? "OK  " : "FAIL"} ${name}${broken.length > 0 ? `: ${broken.length} times\n${broken.slice(0, 5).map((item) => `       ${item.text}`).join("\n")}` : ""}`;
  const event = (name) => events[name] ?? 0;
  return `# CivicLoop simulation report: SIMULATED, not real data

Seed "${settings.seed}", ${settings.hours} hours from ${new Date(settings.start).toLocaleString("en-GB")}, ${settings.drivers} drivers, ${settings.bins} dustbins.
Repeat it with the same options and --seed ${settings.seed}

## Result

${table(["", "CivicLoop", ...(fixed ? ["Fixed daily route"] : [])], ROWS.map(([name, read]) => [name, read(app), ...(fixed ? [read(fixed)] : [])]))}
${fixed ? `
The same waste, trucks, breakdowns and blocked roads for both. Waiting: from 76% until emptied.
The fixed route skipped ${fixed.skipped} dustbins (road blocked or shift over).
` : ""}
## Trucks with CivicLoop

${table(["Driver", "km", "Unloadings", "Mean fill", "Highest fill", "Left in it"], app.trucks.map((truck) => [truck.name, show(truck.km), show(truck.unloads), show(truck.fillMean, "%"), truck.unloads > 0 ? show(truck.fillMax, "%") : "-", show(truck.leftL, " L")]))}

## Rules (${checks.rounds} checks, one each simulated minute)

${rule("No dustbin has two drivers", checks.twoDrivers)}
${rule("No truck holds more than its capacity", checks.overCapacity)}
${rule("No stop is verified without 3 valid readings", checks.noReading)}

The sensor verified ${checks.verified} stops, the handler approved ${checks.approved}. Verified although nobody emptied it: ${checks.verifiedButNotEmptied}.
The fullest plan (collected + assigned) was ${checks.highestPlanPercent}% of a truck. The limit when a stop is given is 90%; dustbins go on filling after that.

## Failed assignments

- Dustbins that waited more than 10 minutes without a driver: ${counted(failed.waitedLong)}
- Drivers who were away and whose dustbins nobody could take at once: ${failed.refusedSituations} (the handler tried ${failed.refusedHandovers} times, every 2 minutes)
- Dustbins that the automatic assignment could not move: ${failed.notMovedAutomatically}
- Stops taken from a driver who was already there: ${failed.takenWhileThere}

## What happened

- Breakdowns ${event("breakdown")}, sensors failed ${event("sensorFailures")}, blocked roads met ${event("blocked")}, partial collections ${event("partial")}, citizen reports ${event("reports")}
- The handler decided ${handler.decisions} times, after ${show(handler.meanMinutes, " minutes")} on average.
- Refused by the rules of the app: ${counted(refusals)}

## Errors: ${errors.length}

${errors.slice(0, 20).map((error) => `- ${error.at} ${error.text.split("\n")[0]}`).join("\n") || "None."}

## Could not be simulated

${NOT_SIMULATED.map((text) => `- ${text}`).join("\n")}

## Speed on this computer

${speed.seconds} seconds for ${speed.calls} calls. Wanted speed: ${speed.wanted}, reached: ${speed.reached}.
Slowest calls: ${speed.slowest.slice(0, 4).map((item) => `${item.name} (${item.count} times, ${item.meanMs} ms)`).join(", ")}.
`;
}
