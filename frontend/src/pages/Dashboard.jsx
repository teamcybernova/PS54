import { Link } from "react-router-dom";
import { Truck, Trash2, CircleAlert, CircleCheck } from "lucide-react";
import BinGauge from "../components/BinGauge.jsx";
import { PriorityLabel, PriorityLegend } from "../components/Labels.jsx";
import { Empty } from "../components/States.jsx";
import { useData } from "../services/DataContext.jsx";
import { setStatus } from "../services/api.js";
import DriverPicker from "../fleet/DriverPicker.jsx";
import { useFleet } from "../fleet/FleetContext.jsx";
import { routeOf } from "../fleet/fleet.js";
import { ft } from "../fleet/text.js";
import { t, tv, tp } from "../i18n/index.js";

export default function Dashboard() {
  const { bins, stats, settings, run } = useData();

  const { fleet, selected } = useFleet();
  const driverStops = selected && routeOf(fleet, selected.id).stops; // null: no driver is highlighted

  // "extra" is a second, smaller link inside the card.
  const cards = [
    {
      label: t("highPriority"), value: stats.highPriority, Icon: Truck, to: "/bins?priority=High", tone: "high",
      extra: { text: `${t("needCollection")}: ${stats.collectionRequired}`, to: "/bins?status=Collection+Required" },
    },
    { label: t("mediumPriority"), value: stats.mediumPriority, Icon: CircleAlert, to: "/bins?priority=Medium", tone: "medium" },
    { label: t("lowPriority"), value: stats.lowPriority, Icon: CircleCheck, to: "/bins?priority=Low", tone: "low" },
    {
      label: t("totalBins"), value: stats.totalBins, Icon: Trash2, to: "/bins",
      extra: { text: `${t("locations")}: ${stats.totalLocations}`, to: "/bins" },
    },
  ];

  const fullestFirst = [...bins].sort((a, b) => b.fillPercentage - a.fillPercentage);
  const toCollect = fullestFirst.filter((bin) => bin.status === "Collection Required");

  return (
    <>
      <header className="page-header">
        <h1>{t("dashboard")}</h1>
        <p className="muted">{t("autoNote")}</p>
      </header>

      <section className="cards" aria-label={t("dashboard")}>
        {cards.map(({ label, value, Icon, to, tone = "", extra }) => (
          <div key={label} className={`card ${tone}`}>
            <Icon size={22} aria-hidden="true" />
            <Link to={to} className="card-main">
              <strong>{value}</strong>
              <span className="label">{label}</span>
            </Link>
            {extra && <Link to={extra.to} className="card-extra">{extra.text}</Link>}
          </div>
        ))}
      </section>

      <DriverPicker />

      <section className="panel">
        <div className="panel-header">
          <h2>{t("fullestFirst")}</h2>
          <PriorityLegend thresholds={settings.priorityThresholds} />
        </div>
        {bins.length === 0 ? (
          <Empty Icon={Trash2} text={t("noBins")}><Link className="button" to="/bins">{t("addBin")}</Link></Empty>
        ) : (
          <ul className="line-up">
            {fullestFirst.map((bin) => {
              const stop = driverStops ? driverStops.indexOf(bin.id) + 1 : 0;
              const highlight = !driverStops ? "" : stop ? " on-route" : " off-route";
              return (
              <li key={bin.id}>
                <Link
                  to={`/bins/${bin.id}`} className={bin.priority.toLowerCase() + highlight}
                  aria-label={`${bin.id}, ${tp(bin.location)}, ${bin.fillPercentage}%, ${tv(bin.priority)}${stop ? `, ${ft("stop", { n: stop })}` : ""}`}
                >
                  <BinGauge fill={bin.fillPercentage} priority={bin.priority} />
                  <strong>{bin.fillPercentage}%</strong>
                  <span>{tv(bin.priority)}, {bin.id}</span>
                  <small>{tp(bin.location)}</small>
                  {stop > 0 && <span className="stop-badge">{ft("stop", { n: stop })}</span>}
                </Link>
              </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="panel">
        <h2>{t("waiting")}</h2>
        {toCollect.length === 0 ? (
          <Empty text={t("noneWaiting")} />
        ) : (
          <ul className="queue">
            {toCollect.map((bin) => (
              <li key={bin.id}>
                <Link to={`/bins/${bin.id}`}>{bin.id}</Link>
                <span className="queue-place">{tp(bin.location)}</span>
                <span className="number">{bin.fillPercentage}%</span>
                <PriorityLabel priority={bin.priority} />
                <button
                  className="button"
                  aria-label={`${t("markCollected")}: ${bin.id}`}
                  onClick={() => run(() => setStatus(bin.id, "Collected"), t("collectedToast", { id: bin.id }))}
                >
                  {t("markCollected")}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
