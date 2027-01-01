import { AppError } from "../middleware/errorHandler.js";
import { getDay, getSavings } from "../services/reportService.js";
import { getUnloads } from "../services/unloadService.js";
import { buildDemo } from "../services/demoService.js";
import { getHotspots } from "../services/hotspotService.js";
import { getImpact } from "../services/impactService.js";
import { getSms } from "../services/smsService.js";

export const reports = (req, res) => {
  const days = Number(req.query.days ?? 7);
  if (!Number.isInteger(days) || days < 1 || days > 90) throw new AppError(400, "days must be a whole number from 1 to 90.");
  res.json({ savings: getSavings(days), day: getDay(req.query.date) });
};
export const impact = (req, res) => {
  const days = Number(req.query.days ?? 7);
  if (![1, 7, 30].includes(days)) throw new AppError(400, "days must be 1, 7 or 30.");
  res.json(getImpact(days));
};
export const hotspots = (req, res) => {
  const days = Number(req.query.days ?? 7);
  if (![7, 30].includes(days)) throw new AppError(400, "days must be 7 or 30.");
  res.json(getHotspots(days));
};
export const unloads = (req, res) => res.json(getUnloads(req.query));
export const demo = (req, res) => res.json(buildDemo());
export const sms = (req, res) => res.json(getSms());
