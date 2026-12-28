import { getDashboardStats, getCollectionHistory } from "../services/statsService.js";
import { simulateAll } from "../services/binService.js";
import { msToNextUpdate } from "../services/sensorService.js";
import { loadSampleData } from "../database/db.js";
import { PRIORITY_THRESHOLDS, COLLECTION_REQUIRED_AT, STATUSES, PRIORITIES, DEPOT } from "../config.js";

export const health = (req, res) => res.json({ status: "ok" });
export const stats = (req, res) => res.json(getDashboardStats());
export const collections = (req, res) => res.json(getCollectionHistory());
export const simulate = (req, res) => res.json(simulateAll());

export const reset = (req, res) => {
  loadSampleData();
  res.json({ message: "The sample data was restored." });
};

export const settings = (req, res) =>
  res.json({
    priorityThresholds: PRIORITY_THRESHOLDS,
    collectionRequiredAt: COLLECTION_REQUIRED_AT,
    statuses: STATUSES,
    priorities: PRIORITIES,
    depot: DEPOT,
    dataIsSimulated: true,
    msToNextUpdate: msToNextUpdate(),
  });
