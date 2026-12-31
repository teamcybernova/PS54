import { getDashboardStats, getCollectionHistory } from "../services/statsService.js";
import { simulateAll } from "../services/binService.js";
import { getSensorMinutes, msToNextUpdate, setSensorMinutes } from "../services/sensorService.js";
import { getAllSettings, saveSettings } from "../services/settingsService.js";
import { assignWaitingBins } from "../services/assignmentService.js";
import { inTransaction, loadSampleData, loadSampleFleet } from "../database/db.js";
import { PRIORITY_THRESHOLDS, COLLECTION_REQUIRED_AT, ALL_STATUSES, STATUSES, PRIORITIES, DEPOT, SETTINGS } from "../config.js";

export const health = (req, res) => res.json({ status: "ok" });
export const stats = (req, res) => res.json(getDashboardStats());
export const collections = (req, res) => res.json(getCollectionHistory());
export const simulate = (req, res) => res.json(simulateAll());

export const reset = (req, res) => {
  inTransaction(() => {
    loadSampleData();
    loadSampleFleet();
    assignWaitingBins();
  });
  res.json({ message: "The sample data was restored." });
};

export const settings = (req, res) =>
  res.json({
    priorityThresholds: PRIORITY_THRESHOLDS,
    collectionRequiredAt: COLLECTION_REQUIRED_AT,
    statuses: STATUSES,
    allStatuses: ALL_STATUSES,
    priorities: PRIORITIES,
    depot: DEPOT,
    dataIsSimulated: true,
    sensorMinutes: getSensorMinutes(),
    msToNextUpdate: msToNextUpdate(),
    limits: getAllSettings(),
    ranges: Object.fromEntries(Object.entries(SETTINGS).map(([name, { min, max, whole }]) => [name, { min, max, whole }])),
  });

export const changeSettings = (req, res) => {
  // Any of the settings can be sent alone. The sensor time also restarts the countdown.
  inTransaction(() => {
    const saved = saveSettings(req.body ?? {});
    if (saved === 0 || req.body.sensorMinutes !== undefined) setSensorMinutes(req.body?.sensorMinutes);
  });
  settings(req, res);
};
