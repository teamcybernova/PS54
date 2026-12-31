import { dateLocale } from "../i18n/index.js";

// For SVG drawings and charts. The colours are set in styles.css.
export const PRIORITY_COLOURS = { Low: "var(--low)", Medium: "var(--medium)", High: "var(--high)" };

export const formatTime = (time, short) =>
  new Date(time).toLocaleString(dateLocale(), {
    ...(!short && { day: "numeric", month: "short", second: "2-digit" }), hour: "numeric", minute: "2-digit",
  });
