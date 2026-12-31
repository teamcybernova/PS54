import { useState } from "react";
import { NavLink } from "react-router-dom";
import { LayoutDashboard, Trash2, ChartColumn, Map, RotateCcw, Languages, ListTodo, LogOut, Settings, Truck } from "lucide-react";
import logo from "../assets/logo-white.png";
import ConfirmDialog from "./ConfirmDialog.jsx";
import { useData } from "../services/DataContext.jsx";
import { resetData } from "../services/api.js";
import { useAuth } from "../services/AuthContext.jsx";
import { t } from "../i18n/index.js";
import { ft } from "../fleet/text.js";

// How many things wait for the handler.
const toDecide = ({ reviews }) => reviews?.verifications.filter((check) => check.state !== "waiting").length ?? 0;

const links = [
  { to: "/", label: "dashboard", Icon: LayoutDashboard },
  { to: "/bins", label: "dustbins", Icon: Trash2 },
  { to: "/analytics", label: "analytics", Icon: ChartColumn },
  { to: "/map", label: "routeMap", Icon: Map },
  { to: "/fleet", label: "fleet", Icon: Truck, text: ft },
  { to: "/reviews", label: "reviews", Icon: ListTodo, count: toDecide },
  { to: "/settings", label: "settings", Icon: Settings },
];

export default function Sidebar({ onChangeLanguage }) {
  const data = useData();
  const { run, bins = [] } = data;
  const real = bins.filter((bin) => bin.sensor.type === "real").map((bin) => bin.id);
  const { logout } = useAuth();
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
        {links.map(({ to, label, Icon, text = t, count }) => {
          const n = count?.(data) ?? 0;
          return (
            <NavLink key={to} to={to} end={to === "/"} aria-label={n > 0 ? `${text(label)}: ${n}` : text(label)} title={text(label)}>
              <Icon size={20} aria-hidden="true" />
              <span>{text(label)}</span>
              {n > 0 && <b className="nav-count">{n}</b>}
            </NavLink>
          );
        })}
      </nav>
      <div className="sidebar-note">
        <p>{real.length > 0 ? t("realNote", { ids: real.join(", ") }) : t("simulatedNote")}</p>
        <button onClick={onChangeLanguage} title={t("changeLanguage")}>
          <Languages size={16} aria-hidden="true" /> {t("changeLanguage")}
        </button>
        <button onClick={() => setAsking(true)}>
          <RotateCcw size={16} aria-hidden="true" /> {t("reset")}
        </button>
        <button onClick={logout}>
          <LogOut size={16} aria-hidden="true" /> {t("logOut")}
        </button>
      </div>
      {asking && (
        <ConfirmDialog
          title={t("resetAsk")}
          text={`${t("resetText")} ${ft("resetAlso")} ${t("resetNote")}`}
          action={t("reset")}
          onConfirm={() => run(resetData, t("resetDone"))}
          onClose={() => setAsking(false)}
        />
      )}
    </aside>
  );
}
