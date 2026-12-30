// Keeps the fleet in the browser (localStorage) and shares it with every page after login.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useData } from "../services/DataContext.jsx";
import { useLocationSharing } from "../services/LocationContext.jsx";
import * as dispatch from "./dispatch.js";

const FleetContext = createContext(null);
export const useFleet = () => useContext(FleetContext);

const KEY = "fleet"; // separate from "user", so a reset never logs anyone out
const HEARTBEAT_EVERY = 30_000; // milliseconds

function parse(text) {
  try {
    const saved = JSON.parse(text);
    return dispatch.isFleet(saved) ? { gpsDriverId: null, ...saved } : null;
  } catch {
    return null;
  }
}

function load() {
  try {
    return parse(localStorage.getItem(KEY)) ?? dispatch.createSampleFleet();
  } catch {
    return dispatch.createSampleFleet();
  }
}

export function FleetProvider({ children }) {
  const { bins, settings } = useData();
  const { status: gpsStatus, position, share } = useLocationSharing();
  const [fleet, setFleet] = useState(load);
  const [selectedId, setSelectedId] = useState(null);
  const latest = useRef(fleet); // always the newest fleet, also between two renders
  const oldBins = useRef(null); // a dustbin list that is too old to use: wait for the next one
  const binsNow = useRef(bins);
  binsNow.current = bins;

  const save = useCallback((next) => {
    if (next === latest.current) return;
    latest.current = next;
    setFleet(next);
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch { /* storage is full or blocked: the fleet still works until the page closes */ }
  }, []);

  // Runs one of the functions in dispatch.js and saves the result. Returns the error, if any.
  const apply = useCallback((work) => {
    const { fleet: next, error } = work(latest.current);
    if (!error) save(next);
    return error;
  }, [save]);

  const options = useMemo(
    () => ({ depot: settings?.depot, collectAt: settings?.collectionRequiredAt }),
    [settings?.depot?.latitude, settings?.depot?.longitude, settings?.collectionRequiredAt]
  );

  // Every time the dustbins or the fleet change, bring the routes up to date.
  useEffect(() => {
    if (!bins || bins === oldBins.current) return;
    oldBins.current = null;
    save(dispatch.syncRoutes(latest.current, bins, options));
  }, [bins, fleet, options, save]);

  // Another tab changed the fleet. That tab may have newer dustbin data than this one, so
  // wait for the next list. Otherwise a collected stop could be put back and counted twice.
  useEffect(() => {
    const onStorage = (event) => {
      if (event.key !== KEY) return;
      const next = parse(event.newValue);
      if (!next) return;
      oldBins.current = binsNow.current;
      latest.current = next;
      setFleet(next);
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  // GPS heartbeat: at once when the position changes, and every 30 seconds.
  const { gpsDriverId } = fleet;
  useEffect(() => {
    if (!gpsDriverId || !position) return;
    const beat = () => {
      const area = dispatch.nearestArea(position, binsNow.current ?? []);
      save(dispatch.heartbeat(latest.current, gpsDriverId, position, area));
    };
    beat();
    const timer = setInterval(beat, HEARTBEAT_EVERY);
    return () => clearInterval(timer);
  }, [gpsDriverId, position, save]);

  const askForGps = () => {
    if (!position && gpsStatus !== "asking") share();
  };

  const value = {
    fleet,
    gpsStatus,
    waiting: dispatch.unassignedBins(fleet, bins ?? []),
    // An offline driver has no route, so it cannot stay selected.
    selected: fleet.drivers.find((driver) => driver.id === selectedId && driver.isOnline) ?? null,
    select: setSelectedId,
    setDuty(driverId, isOnline) {
      const error = apply((now) => dispatch.setDuty(now, driverId, isOnline, bins, { ...options, point: position }));
      if (!error && latest.current.gpsDriverId === driverId) askForGps();
      return { error, stops: dispatch.routeOf(latest.current, driverId).stops.length };
    },
    followGps(driverId) {
      save({ ...latest.current, gpsDriverId: driverId });
      askForGps();
    },
    addTruck: (plate) => apply((now) => dispatch.addTruck(now, plate)),
    addDriver: (driver) => apply((now) => dispatch.addDriver(now, driver)),
    assignTruck: (driverId, truckId) => apply((now) => dispatch.assignTruck(now, driverId, truckId)),
    // binsChange: the dustbins were reset too, so wait until the new list has arrived.
    reset({ binsChange = false } = {}) {
      if (binsChange) oldBins.current = binsNow.current;
      setSelectedId(null);
      save(dispatch.createSampleFleet());
    },
  };
  return <FleetContext.Provider value={value}>{children}</FleetContext.Provider>;
}
