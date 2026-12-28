import { dateLocale } from "../i18n/index.js";

export const PRIORITY_COLOURS = { Low: "#2E8B57", Medium: "#E08A00", High: "#C8322B" };

export const formatTime = (iso) =>
  new Date(iso).toLocaleString(dateLocale(), {
    day: "numeric", month: "short", hour: "numeric", minute: "2-digit", second: "2-digit",
  });
