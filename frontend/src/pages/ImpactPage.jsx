// The impact dashboard: what the dynamic routes saved against a fixed daily route, and overflow incidents.
import { useEffect, useState } from "react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Fuel, IndianRupee, Leaf, Route, Trash2 } from "lucide-react";
import LimitsForm from "../components/LimitsForm.jsx";
import { Empty, Loading } from "../components/States.jsx";
import * as api from "../services/api.js";
import { useData } from "../services/DataContext.jsx";
import { formatDay } from "../services/format.js";
import { t } from "../i18n/index.js";

const PERIODS = [1, 7, 30];
const TEAL = "var(--teal)";
const text = { fill: TEAL, fontSize: 14 };

function Cards({ impact }) {
  const cards = [
    { label: "distance", value: t("km", { x: impact.savedKm }), Icon: Route },
    { label: "fuel", value: t("litres", { x: impact.savedLitres }), Icon: Fuel },
    { label: "co2", value: t("kg", { x: impact.savedCo2 }), Icon: Leaf },
    { label: "cost", value: `₹ ${impact.savedCost}`, Icon: IndianRupee },
  ];
  return (
    <div className="cards impact-cards">
      {cards.map(({ label, value, Icon }) => (
        <div key={label} className="card plain">
          <span className="label">{t("saved")}: {t(label)}</span>
          <strong dir="ltr">{value}</strong>
          <Icon size={24} aria-hidden="true" />
        </div>
      ))}
    </div>
  );
}

// series: [[name of the value, its text, its colour], ...]
function DayChart({ perDay, series, unit = "" }) {
  return (
    <ResponsiveContainer width="100%" height={260}>
      <BarChart data={perDay} barGap={2} margin={{ top: 8, left: -12, right: 8 }}>
        <CartesianGrid vertical={false} stroke="var(--line)" />
        <XAxis dataKey="date" tickFormatter={formatDay} minTickGap={16} tickLine={false} axisLine={{ stroke: "var(--edge)" }} tick={text} />
        <YAxis allowDecimals={false} axisLine={false} tickLine={false} tick={text} />
        <Tooltip cursor={{ fill: "var(--mint)" }} labelFormatter={formatDay} formatter={(value) => `${value}${unit}`} itemStyle={{ color: TEAL }} />
        {series.length > 1 && <Legend formatter={(label) => <span className="legend-text">{label}</span>} />}
        {series.map(([key, label, fill]) => <Bar key={key} dataKey={key} name={label} fill={fill} maxBarSize={24} radius={[4, 4, 0, 0]} isAnimationActive={false} />)}
      </BarChart>
    </ResponsiveContainer>
  );
}

// Every step of the sum, with the numbers that were used.
function Calculation({ impact }) {
  const { activeDays, fixedKmPerDay, fixedKm, dynamicKm, savedKm, kmPerLitre, co2PerLitre, fuelPrice } = impact;
  const litres = `${savedKm} km ÷ ${kmPerLitre} km/l`;
  const rows = [
    [t("fixedRoute"), `${activeDays} × ${fixedKmPerDay} km`, t("km", { x: fixedKm })],
    [`${t("saved")}: ${t("distance")}`, `${fixedKm} km − ${dynamicKm} km`, t("km", { x: savedKm })],
    [`${t("saved")}: ${t("fuel")}`, litres, t("litres", { x: impact.savedLitres })],
    [`${t("saved")}: ${t("co2")}`, `${litres} × ${co2PerLitre} kg/l`, t("kg", { x: impact.savedCo2 })],
    [`${t("saved")}: ${t("cost")}`, `${litres} × ₹ ${fuelPrice}/l`, `₹ ${impact.savedCost}`],
  ];
  return (
    <section className="panel">
      <h2>{t("calculation")}</h2>
      <p>{t("calcDriven")} {t("savingsNote", { n: activeDays, x: impact.bins, y: fixedKmPerDay })} {t(impact.isRoad ? "savingsRoad" : "savingsStraight")}</p>
      <div className="table-wrap rows">
        <table className="card-table calculation">
          <tbody>
            <tr><th scope="row">{t("dynamicRoutes")}</th><td>{t("stops", { x: impact.stops })}</td><td><strong>{t("km", { x: dynamicKm })}</strong></td></tr>
            {rows.map(([name, sum, result]) => (
              <tr key={name}><th scope="row">{name}</th><td><span dir="ltr">{sum}</span></td><td><strong dir="ltr">{result}</strong></td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export default function ImpactPage() {
  const { settings, nextUpdateAt } = useData();
  const [days, setDays] = useState(7);
  const [impact, setImpact] = useState(null);
  const [error, setError] = useState("");
  const { kmPerLitre, fuelPrice, co2PerLitre } = settings.limits;

  useEffect(() => {
    let isCurrent = true;
    api.getImpact(days).then(
      (answer) => { if (isCurrent) { setImpact(answer); setError(""); } },
      (problem) => { if (isCurrent) setError(problem.message); }
    );
    return () => { isCurrent = false; };
  }, [days, kmPerLitre, fuelPrice, co2PerLitre, nextUpdateAt]);

  return (
    <>
      <header className="page-header map-header">
        <h1>{t("impact")} <span className="badge">{t("estimate")}</span></h1>
        <div className="button-row" role="group" aria-label={t("period")}>
          {PERIODS.map((n) => <button key={n} className="button" aria-pressed={days === n} onClick={() => setDays(n)}>{n === 1 ? t("today") : t("lastDays", { n })}</button>)}
        </div>
      </header>
      {error && <p className="field-error" role="alert">{error}</p>}
      {!impact && !error && <Loading />}
      {impact && (
        <>
          {impact.isSimulated && <p><span className="badge">{t("simulatedData")}</span></p>}
          {impact.data === "none" ? (
            <section className="panel"><Empty Icon={Leaf} text={t("notEnoughData")}><p>{t("calcDriven")}</p></Empty></section>
          ) : (
            <>
              {impact.data === "limited" && <p className="notice" role="status">{t("impactLimited", { n: impact.activeDays, x: impact.stops })}</p>}
              {impact.hasToday && <p className="muted">{t("todayNote")}</p>}
              <Cards impact={impact} />
              <section className="panel">
                <h2>{t("distancePerDay")}</h2>
                <DayChart perDay={impact.perDay} unit=" km" series={[["dynamicKm", t("dynamicRoutes"), TEAL], ["fixedKm", t("fixedRoute"), "var(--marigold)"]]} />
              </section>
            </>
          )}
          <section className="panel">
            <div className="panel-header"><h2>{t("overflows")}</h2><strong className="big-number">{impact.overflows}</strong></div>
            {impact.overflows > 0 && <DayChart perDay={impact.perDay} series={[["overflows", t("overflows"), "var(--coral)"]]} />}
            <p className="muted"><Trash2 size={16} aria-hidden="true" /> {t("overflowNote", { x: impact.overflowAt })}</p>
          </section>
          {impact.data !== "none" && <Calculation impact={impact} />}
        </>
      )}
      <LimitsForm title={t("fuelTitle")} names={["kmPerLitre", "fuelPrice", "co2PerLitre"]} />
    </>
  );
}
