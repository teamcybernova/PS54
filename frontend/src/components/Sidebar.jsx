import { useState } from "react";
import { NavLink } from "react-router-dom";
import { LayoutDashboard, Trash2, ChartColumn, Map, RotateCcw, Languages } from "lucide-react";
import logo from "../assets/bin.svg";
import ConfirmDialog from "./ConfirmDialog.jsx";
import { useData } from "../services/DataContext.jsx";
import { resetData } from "../services/api.js";
import { t } from "../i18n/index.js";

const links = [
  { to: "/", label: "dashboard", Icon: LayoutDashboard },
  { to: "/bins", label: "dustbins", Icon: Trash2 },
  { to: "/analytics", label: "analytics", Icon: ChartColumn },
  { to: "/map", label: "routeMap", Icon: Map },
];

export default function Sidebar({ onChangeUser }) {
  const { run } = useData();
  const [asking, setAsking] = useState(false);

  return (
    <aside className="sidebar">
      <div className="brand">
        <img src={logo} alt="" width="36" height="36" />
        <span>{t("app")}</span>
      </div>
      <nav aria-label="Main">
        {links.map(({ to, label, Icon }) => (
          <NavLink key={to} to={to} end={to === "/"} aria-label={t(label)} title={t(label)}>
            <Icon size={20} aria-hidden="true" />
            <span>{t(label)}</span>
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
          text={t("resetText")}
          action={t("reset")}
          onConfirm={() => run(resetData, t("resetDone"))}
          onClose={() => setAsking(false)}
        />
      )}
    </aside>
  );
}
