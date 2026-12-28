import { Link } from "react-router-dom";
import { Truck, Trash2, MapPin, TriangleAlert, CircleAlert, CircleCheck } from "lucide-react";
import BinGauge from "../components/BinGauge.jsx";
import { PriorityLabel, PriorityLegend } from "../components/Labels.jsx";
import { useData } from "../services/DataContext.jsx";
import { setStatus } from "../services/api.js";
import { t, tv, tp } from "../i18n/index.js";

export default function Dashboard() {
  const { bins, stats, settings, run } = useData();

  const cards = [
    { label: t("needCollection"), value: stats.collectionRequired, Icon: Truck, to: "/bins?status=Collection+Required", tone: "lead" },
    { label: t("highPriority"), value: stats.highPriority, Icon: TriangleAlert, to: "/bins?priority=High", tone: "high" },
    { label: t("mediumPriority"), value: stats.mediumPriority, Icon: CircleAlert, to: "/bins?priority=Medium", tone: "medium" },
    { label: t("lowPriority"), value: stats.lowPriority, Icon: CircleCheck, to: "/bins?priority=Low", tone: "low" },
    { label: t("totalBins"), value: stats.totalBins, Icon: Trash2, to: "/bins" },
    { label: t("locations"), value: stats.totalLocations, Icon: MapPin, to: "/bins" },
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
        {cards.map(({ label, value, Icon, to, tone = "" }) => (
          <Link key={label} to={to} className={`card ${tone}`}>
            <Icon size={22} aria-hidden="true" />
            <strong>{value}</strong>
            <span>{label}</span>
          </Link>
        ))}
      </section>

      <section className="panel">
        <div className="panel-header">
          <h2>{t("fullestFirst")}</h2>
          <PriorityLegend thresholds={settings.priorityThresholds} />
        </div>
        {bins.length === 0 ? (
          <p>{t("noBins")} <Link to="/bins">{t("addBin")}</Link></p>
        ) : (
          <ul className="line-up">
            {fullestFirst.map((bin) => (
              <li key={bin.id}>
                <Link
                  to={`/bins/${bin.id}`}
                  aria-label={`${bin.id}, ${tp(bin.location)}, ${bin.fillPercentage}%, ${tv(bin.priority)}`}
                >
                  <BinGauge fill={bin.fillPercentage} priority={bin.priority} />
                  <strong>{bin.fillPercentage}%</strong>
                  <span>{bin.id}</span>
                  <small>{tp(bin.location)}</small>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="panel">
        <h2>{t("waiting")}</h2>
        {toCollect.length === 0 ? (
          <p className="muted">{t("noneWaiting")}</p>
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
