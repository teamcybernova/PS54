// How full a truck is: what was collected, what is assigned, and the line at 90% that is never crossed.
import { t } from "../i18n/index.js";

export default function CapacityBar({ load }) {
  const { capacityL, limitL, collectedL, assignedL } = load;
  if (!capacityL) return <small className="field-error">{t("needsVolume")}</small>;
  const share = (litres) => `${Math.min(100, (litres / capacityL) * 100)}%`;
  const total = Math.round(collectedL + assignedL);
  return (
    <div className="capacity">
      <span className="capacity-text">
        <strong>{t("loadOf", { x: total, y: Math.round(limitL) })}</strong>
        <span>{t("loadParts", { x: Math.round(collectedL), y: Math.round(assignedL) })}</span>
      </span>
      <span className={`capacity-bar ${total > limitL + 1 ? "over" : ""}`} aria-hidden="true">
        <i className="collected" style={{ width: share(collectedL) }} />
        <i className="assigned" style={{ width: share(assignedL) }} />
        <b style={{ insetInlineStart: share(limitL) }} />
      </span>
    </div>
  );
}
