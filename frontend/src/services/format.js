import { dateLocale } from "../i18n/index.js";

// For SVG drawings and charts. The colours are set in styles.css.
export const PRIORITY_COLOURS = { Low: "var(--low)", Medium: "var(--medium)", High: "var(--high)" };

export const formatTime = (iso) =>
  new Date(iso).toLocaleString(dateLocale(), {
    day: "numeric", month: "short", hour: "numeric", minute: "2-digit", second: "2-digit",
  });
