// The savings estimate and the summary of one day. Other buttons show the dumping site
// log and the saved shift checklists.
import { useEffect, useState } from "react";
import { CircleCheck, CircleDashed, CircleX, Clock } from "lucide-react";
import LimitsForm from "../components/LimitsForm.jsx";
import { Loading } from "../components/States.jsx";
import * as api from "../services/api.js";
import { useData } from "../services/DataContext.jsx";
import { formatTime } from "../services/format.js";
import { ChecklistHistory } from "../fleet/Checklists.jsx";
import DumpLog from "../fleet/DumpLog.jsx";
import { t, tp } from "../i18n/index.js";

const PERIODS = [7, 30, 90];

function Savings({ savings, days, onDays }) {
  const rows = [
    ["distance", (which) => t("km", { x: savings[`${which}Km`] })],
    ["fuel", (which) => t("litres", { x: savings[`${which}Litres`] })],
    ["cost", (which) => `₹ ${savings[`${which}Cost`]}`],
  ];
  return (
    <section className="panel">
      <div className="panel-header">
        <h2>{t("savings")} <span className="badge">{t("estimate")}</span></h2>
        <select aria-label={t("period")} value={days} onChange={(event) => onDays(Number(event.target.value))}>
          {PERIODS.map((n) => <option key={n} value={n}>{t("lastDays", { n })}</option>)}
        </select>
      </div>
      {savings.activeDays === 0 ? <p className="muted">{t("notEnoughData")}</p> : (
        <div className="table-wrap rows">
          <table className="card-table">
            <thead><tr><th><span className="hidden-label">{t("savings")}</span></th>{["dynamicRoutes", "fixedRoute", "saved"].map((key) => <th key={key}>{t(key)}</th>)}</tr></thead>
            <tbody>
              {rows.map(([name, show]) => (
                <tr key={name}>
                  <th scope="row">{t(name)}</th>
                  <td data-label={t("dynamicRoutes")}><span dir="ltr">{show("dynamic")}</span></td>
                  <td data-label={t("fixedRoute")}><span dir="ltr">{show("fixed")}</span></td>
                  <td data-label={t("saved")}><strong dir="ltr">{show("saved")}</strong></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="muted">
        {t("savingsNote", { n: savings.activeDays, x: savings.bins, y: savings.fixedKmPerDay })} {t(savings.isRoad ? "savingsRoad" : "savingsStraight")}
      </p>
    </section>
  );
}

const GROUPS = [
  ["collected", "dayCollected", CircleCheck], ["partial", "dayPartial", CircleDashed], ["rejected", "dayRejected", CircleX], ["missed", "dayMissed", Clock],
];

function Day({ day, onDate }) {
  return (
    <section className="panel">
      <div className="panel-header">
        <h2>{t("daySummary")}</h2>
        <input type="date" aria-label={t("daySummary")} value={day.date} onChange={(event) => event.target.value && onDate(event.target.value)} />
      </div>
      <div className="day-groups">
        {GROUPS.map(([name, label, Icon]) => (
          <div key={name}>
            <h3><Icon size={20} aria-hidden="true" /> {t(label)}: <span className="number">{day[name].length}</span></h3>
            <ul className="visit-list">
              {day[name].map((item) => (
                <li key={item.at + item.binId}>
                  <span><strong>{item.binId}</strong> {tp(item.location ?? "")}<small className="cell-note">{item.driverName}</small></span>
                  <span className="muted">{formatTime(item.at, true)}</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <p className="muted">{t("missedNote")}</p>
    </section>
  );
}

function Summary() {
  const { settings, nextUpdateAt } = useData();
  const [days, setDays] = useState(7);
  const [date, setDate] = useState(""); // empty: today
  const [report, setReport] = useState(null);
  const [error, setError] = useState("");
  const { kmPerLitre, fuelPrice } = settings.limits;

  useEffect(() => {
    let isCurrent = true;
    api.getReports(days, date).then(
      (answer) => { if (isCurrent) { setReport(answer); setError(""); } },
      (problem) => { if (isCurrent) setError(problem.message); }
    );
    return () => { isCurrent = false; };
  }, [days, date, kmPerLitre, fuelPrice, nextUpdateAt]);

  return (
    <>
      {error && <p className="field-error" role="alert">{error}</p>}
      {!report && !error && <Loading />}
      {report && (
        <>
          <Day day={report.day} onDate={setDate} />
          <Savings savings={report.savings} days={days} onDays={setDays} />
        </>
      )}
      <LimitsForm title={t("fuelTitle")} names={["kmPerLitre", "fuelPrice"]} />
    </>
  );
}

const VIEWS = { reports: Summary, dumpLog: DumpLog, checklist: ChecklistHistory };

export default function ReportsPage() {
  const [view, setView] = useState("reports");
  const View = VIEWS[view];
  return (
    <>
      <header className="page-header map-header">
        <h1>{t("reports")}</h1>
        <div className="button-row">
          {Object.keys(VIEWS).map((name) => <button key={name} className="button" aria-pressed={view === name} onClick={() => setView(name)}>{t(name === "reports" ? "daySummary" : name)}</button>)}
        </div>
      </header>
      <View />
    </>
  );
}
