import { AppError } from "../middleware/errorHandler.js";
import { getDay, getSavings } from "../services/reportService.js";
import { getSms } from "../services/smsService.js";

export const reports = (req, res) => {
  const days = Number(req.query.days ?? 7);
  if (!Number.isInteger(days) || days < 1 || days > 90) throw new AppError(400, "days must be a whole number from 1 to 90.");
  res.json({ savings: getSavings(days), day: getDay(req.query.date) });
};
export const sms = (req, res) => res.json(getSms());
