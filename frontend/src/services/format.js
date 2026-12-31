import { dateLocale, t } from "../i18n/index.js";

// For SVG drawings and charts. The colours are set in styles.css.
export const PRIORITY_COLOURS = { Low: "var(--low)", Medium: "var(--medium)", High: "var(--high)" };

export const formatTime = (time, short) =>
  new Date(time).toLocaleString(dateLocale(), {
    ...(!short && { day: "numeric", month: "short", second: "2-digit" }), hour: "numeric", minute: "2-digit",
  });

// When a dustbin will probably be full.
export function fullText({ fullAt, fillPercentage }) {
  if (fillPercentage >= 100) return t("fullNow");
  if (!fullAt) return t("notEnoughData");
  const isToday = Date.parse(fullAt) - Date.now() < 12 * 3_600_000;
  return t("about", { x: isToday ? formatTime(fullAt, true) : new Date(fullAt).toLocaleString(dateLocale(), { day: "numeric", month: "short", hour: "numeric" }) });
}
