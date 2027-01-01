// DEMO MODE. A short story with invented dustbins and drivers: a dustbin fills up, a driver gets it and collects
// it, the sensor checks it and the numbers change. The rules are the real ones (dispatch, priority and
// verification), but this file never touches the database, the SMS or a sensor: it must not import them.
// The website plays the frames.
import { COLLECTION_REQUIRED_AT, DEPOT, SETTINGS } from "../config.js";
import { assignRoutesToOnlineDrivers } from "./dispatch.js";
import { calculatePriority } from "./priorityService.js";
import { judge } from "./verificationRules.js";

const BINS = [
  ["DEMO-1", "Demo Market", 18.9905, 72.8275, 64, "wet"], ["DEMO-2", "Demo Station", 18.9745, 72.8345, 48, "dry"],
  ["DEMO-3", "Demo Garden", 18.9975, 72.8375, 22, "wet"], ["DEMO-4", "Demo School", 18.9805, 72.8215, 35, "dry"],
];
const DRIVERS = [
  { id: "DEMO-A", name: "Demo driver A", lat: 18.984, lng: 72.843, accepts: ["wet", "dry"] },
  { id: "DEMO-B", name: "Demo driver B", lat: 18.968, lng: 72.829, accepts: ["dry"] },
];
const FILLING = [71, 79, 86, 93]; // the levels of the first dustbin
const AFTER = [7, 5, 6]; // what its sensor says after the collection
const MOVES = 5; // frames on the way to the dustbin

const limits = Object.fromEntries(["verifiedMax", "partlyMax", "minDrop"].map((name) => [name, SETTINGS[name].value]));

// Returns { depot, frames }. Each frame is the whole picture: { step, ms, focus, bins, drivers, route, readings, result, stats }.
export function buildDemo() {
  let bins = BINS.map(([id, location, latitude, longitude, fillPercentage, wasteType]) => ({ id, location, latitude, longitude, fillPercentage, wasteType, status: "Pending" }));
  let drivers = DRIVERS.map((driver) => ({ ...driver, isOnline: true }));
  let route = null; // { driverId, stops }
  let readings = [];
  let result = null;
  let collected = 0;
  const focus = BINS[0][0];
  const frames = [];

  const change = (changes) => { bins = bins.map((bin) => (bin.id === focus ? { ...bin, ...changes } : bin)); };
  const show = (step, ms) => {
    const shown = bins.map((bin) => ({ ...bin, priority: calculatePriority(bin.fillPercentage) }));
    const count = (priority) => shown.filter((bin) => bin.priority === priority).length;
    frames.push({
      step, ms, focus, bins: shown, drivers, route, readings, result,
      stats: { high: count("High"), medium: count("Medium"), low: count("Low"), waiting: shown.filter((bin) => bin.status === "Collection Required").length, collected },
    });
  };

  // 1. The dustbin fills up.
  show("fill", 1500);
  for (const level of FILLING) {
    change({ fillPercentage: level, ...(level >= COLLECTION_REQUIRED_AT && { status: "Collection Required" }) });
    show("fill", 1100);
  }

  // 2. The real dispatch chooses the driver.
  const { routes } = assignRoutesToOnlineDrivers(drivers, bins.filter((bin) => bin.status === "Collection Required"), { end: DEPOT });
  const [driverId, stops] = Object.entries(routes).find(([, ids]) => ids.length > 0);
  route = { driverId, stops };
  show("assign", 2200);

  // 3. The driver goes there and collects it.
  const target = bins.find((bin) => bin.id === focus);
  const start = drivers.find((driver) => driver.id === driverId);
  for (let i = 1; i <= MOVES; i++) {
    const part = i / MOVES;
    drivers = drivers.map((driver) => (driver.id !== driverId ? driver : { ...driver, lat: start.lat + (target.latitude - start.lat) * part, lng: start.lng + (target.longitude - start.lng) * part }));
    show("collect", 700);
  }
  change({ status: "Verifying" });
  show("collect", 1600);

  // 4. Three new readings of its sensor, and the real verification.
  for (const level of AFTER) {
    readings = [...readings, level];
    change({ fillPercentage: level });
    show("verify", 1100);
  }
  result = judge({ baseline: target.fillPercentage, levels: readings }, limits);
  show("verify", 1600);

  // 5. The dashboard.
  change({ status: "Collected", fillPercentage: result.level });
  route = null;
  collected = 1;
  show("done", 2500);
  return { depot: DEPOT, frames };
}
