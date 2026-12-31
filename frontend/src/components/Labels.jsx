import { AlarmClock, CircleCheck, CircleDashed, Clock, Hourglass, Truck, Wifi, WifiOff } from "lucide-react";
import { t, tv } from "../i18n/index.js";

// The priority always comes from the backend. This only picks its colour.
export function PriorityLabel({ priority }) {
  return <span className={`priority ${priority.toLowerCase()}`}>{tv(priority)}</span>;
}

const statusIcons = { Pending: Clock, "Collection Required": Truck, Collected: CircleCheck, Verifying: Hourglass, "Partly collected": CircleDashed };

// A dustbin that stayed High for too long.
export const OverdueLabel = ({ bin }) => bin.isOverdue && <span className="badge overdue"><AlarmClock size={15} aria-hidden="true" /> {t("overdue")}</span>;

export function StatusLabel({ status }) {
  const Icon = statusIcons[status];
  return <span className="status"><Icon size={16} aria-hidden="true" /> {tv(status)}</span>;
}

// Only a real sensor can be offline.
const SENSOR_TEXT = { online: "sensorOnline", offline: "sensorOffline", faulty: "sensorFaulty", waiting: "sensorWaiting" };
export function SensorState({ sensor }) {
  if (sensor.type !== "real") return null;
  const works = sensor.state === "online";
  const Icon = works ? Wifi : WifiOff;
  return <span className={works ? "badge" : "badge alert"}><Icon size={15} aria-hidden="true" /> {t(SENSOR_TEXT[sensor.state])}</span>;
}

export function PriorityLegend({ thresholds: { lowMax, mediumMax } }) {
  const ranges = {
    High: t("above", { x: mediumMax }),
    Medium: t("aboveTo", { x: lowMax, y: mediumMax }),
    Low: t("upTo", { x: lowMax }),
  };
  return (
    <ul className="legend">
      {Object.entries(ranges).map(([name, range]) => (
        <li key={name}>
          <i className={`priority-fill ${name.toLowerCase()}`} /> {tv(name)}: {range}
        </li>
      ))}
    </ul>
  );
}
