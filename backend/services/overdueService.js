// A dustbin that stayed High for too long is "Overdue" and is given out first.
import { getSetting } from "./settingsService.js";

export const isOverdue = (bin) =>
  bin.priority === "High" && bin.highSince !== null && Date.now() - Date.parse(bin.highSince) > getSetting("overdueMinutes") * 60_000;
export const withOverdue = (bin) => ({ ...bin, isOverdue: isOverdue(bin) });
