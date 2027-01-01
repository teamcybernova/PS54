// What a truck holds before and after an assignment: collected + already assigned + new, as litres, as a
// share of the usable capacity (90% of the volume) and as a bar. load comes from the backend; without newL
// only the first line is shown.
import { t } from "../i18n/index.js";
import { sumOf } from "./fleet.js";

function Line({ label, load }) {
  const { a, b, c, total, percent, limitL } = sumOf(load);
  const width = (litres) => `${Math.min(100, (litres / limitL) * 100)}%`;
  return (
    <span className="load-line">
      <span className="load-text"><strong>{label}</strong> <span>{t("loadSum", { a, b, c, d: total })}</span></span>
      <span className="load-share">{t("loadShare", { x: percent, y: limitL })}</span>
      <span className={`capacity-bar ${percent > 100 ? "over" : ""}`} aria-hidden="true">
        <i className="collected" style={{ width: width(a) }} />
        <i className="assigned" style={{ width: width(b) }} />
        <i className="new" style={{ width: width(c) }} />
      </span>
    </span>
  );
}

export default function LoadChange({ load }) {
  if (!load.limitL) return null;
  return (
    <span className="load-change">
      <Line label={t("before")} load={{ ...load, newL: 0 }} />
      {load.newL !== undefined && <Line label={t("after")} load={load} />}
    </span>
  );
}
