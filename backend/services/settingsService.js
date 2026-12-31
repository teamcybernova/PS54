// The numbers and texts that the handler can change on the website. Kept in the database.
import { db, inTransaction } from "../database/db.js";
import { SETTINGS } from "../config.js";
import { AppError } from "../middleware/errorHandler.js";

export function getSetting(name) {
  const saved = db.prepare("SELECT value FROM settings WHERE name = ?").get(name);
  const { type, value } = SETTINGS[name];
  if (!saved) return value;
  return type === "text" ? saved.value : Number(saved.value);
}

export const getAllSettings = () => Object.fromEntries(Object.keys(SETTINGS).map((name) => [name, getSetting(name)]));

function check(name, value) {
  const { type, min, max, whole, pattern } = SETTINGS[name];
  const fits = type === "text"
    ? typeof value === "string" && value.length <= max && (value === "" || pattern.test(value))
    : typeof value === "number" && value >= min && value <= max && (!whole || Number.isInteger(value));
  if (!fits) throw new AppError(400, `${name} is not valid.`, { [name]: "Check this value." }, "badSetting");
}

// Saves only the known names in changes. Either all are saved or none.
export function saveSettings(changes) {
  const names = Object.keys(changes).filter((name) => Object.hasOwn(SETTINGS, name));
  inTransaction(() => {
    for (const name of names) {
      const value = typeof changes[name] === "string" ? changes[name].trim() : changes[name];
      check(name, value);
      db.prepare("INSERT INTO settings (name, value) VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value").run(name, String(value));
    }
    if (getSetting("verifiedMax") >= getSetting("partlyMax")) {
      throw new AppError(400, "The limit for verified must be lower than the limit for partly collected.", { partlyMax: "Check this value." }, "badSetting");
    }
  });
  return names.length;
}
