import { useState } from "react";
import { NavLink } from "react-router-dom";
import { LayoutDashboard, Trash2, ChartColumn, Map, RotateCcw, Languages, Truck } from "lucide-react";
import logo from "../assets/logo-white.png";
import ConfirmDialog from "./ConfirmDialog.jsx";
import { useData } from "../services/DataContext.jsx";
import { resetData } from "../services/api.js";
import { t } from "../i18n/index.js";
import { useFleet } from "../fleet/FleetContext.jsx";
import { ft } from "../fleet/text.js";

const links = [
  { to: "/", label: "dashboard", Icon: LayoutDashboard },
  { to: "/bins", label: "dustbins", Icon: Trash2 },
  { to: "/analytics", label: "analytics", Icon: ChartColumn },
  { to: "/map", label: "routeMap", Icon: Map },
  { to: "/fleet", label: "fleet", Icon: Truck, text: ft },
];

export default function Sidebar({ onChangeUser }) {
  const { run } = useData();
  const fleet = useFleet();
  const [asking, setAsking] = useState(false);

  return (
    <aside className="sidebar">
      <div className="brand">
        <img src={logo} alt="" width="60" height="60" />
        <div>
          <strong>CivicLoop</strong>
          <span>{t("app")}</span>
        </div>
      </div>
      <nav aria-label="Main">
        {links.map(({ to, label, Icon, text = t }) => (
          <NavLink key={to} to={to} end={to === "/"} aria-label={text(label)} title={text(label)}>
            <Icon size={20} aria-hidden="true" />
            <span>{text(label)}</span>
          </NavLink>
        ))}
      </nav>
      <div className="sidebar-note">
        <p>{t("simulatedNote")}</p>
        <button onClick={onChangeUser} title={t("changeUser")}>
          <Languages size={16} aria-hidden="true" /> {t("changeUser")}
        </button>
        <button onClick={() => setAsking(true)}>
          <RotateCcw size={16} aria-hidden="true" /> {t("reset")}
        </button>
      </div>
      {asking && (
        <ConfirmDialog
          title={t("resetAsk")}
          text={`${t("resetText")} ${ft("resetAlso")}`}
          action={t("reset")}
          onConfirm={() => run(async () => {
            await resetData();
            fleet.reset({ binsChange: true });
          }, t("resetDone"))}
          onClose={() => setAsking(false)}
        />
      )}
    </aside>
  );
}
