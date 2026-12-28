import { CircleCheck, Clock, Truck } from "lucide-react";
import { PRIORITY_COLOURS } from "../services/format.js";
import { t, tv } from "../i18n/index.js";

// The priority always comes from the backend. This only picks its colour.
export function PriorityLabel({ priority }) {
  return <span className={`priority ${priority.toLowerCase()}`}>{tv(priority)}</span>;
}

const statusIcons = { Pending: Clock, "Collection Required": Truck, Collected: CircleCheck };

export function StatusLabel({ status }) {
  const Icon = statusIcons[status];
  return <span className="status"><Icon size={16} aria-hidden="true" /> {tv(status)}</span>;
}

export function PriorityLegend({ thresholds: { lowMax, mediumMax } }) {
  const ranges = {
    Low: t("upTo", { x: lowMax }),
    Medium: t("aboveTo", { x: lowMax, y: mediumMax }),
    High: t("above", { x: mediumMax }),
  };
  return (
    <ul className="legend">
      {Object.entries(ranges).map(([name, range]) => (
        <li key={name}>
          <i style={{ background: PRIORITY_COLOURS[name] }} /> {tv(name)}, {range}
        </li>
      ))}
    </ul>
  );
}
