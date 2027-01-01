// The dumping site log: every unloading, with filters.
import { useEffect, useState } from "react";
import { Check, Hourglass, PackageOpen } from "lucide-react";
import { Empty, Loading } from "../components/States.jsx";
import * as api from "../services/api.js";
import { useData } from "../services/DataContext.jsx";
import { formatTime } from "../services/format.js";
import { t } from "../i18n/index.js";

const NONE = { from: "", to: "", truck: "", driver: "", type: "", site: "", state: "" };
const TYPES = ["wet", "dry", "hazardous", "unknown"];
const typeText = (type) => (type === "unknown" ? t("unknown") : t(`waste_${type}`));
const siteText = (site) => (site === "Depot (simulated)" ? t("depot") : site);

export default function DumpLog() {
  const { nextUpdateAt } = useData();
  const [filters, setFilters] = useState(NONE);
  const [log, setLog] = useState(null);
  const [error, setError] = useState("");
  const set = (name) => (event) => setFilters({ ...filters, [name]: event.target.value });

  useEffect(() => {
    let isCurrent = true;
    api.getUnloads(filters).then(
      (answer) => { if (isCurrent) { setLog(answer); setError(""); } },
      (problem) => { if (isCurrent) setError(problem.message); }
    );
    return () => { isCurrent = false; };
  }, [filters, nextUpdateAt]);

  // options: [[value, text], ...]
  const choice = (name, all, options) => (
    <select aria-label={all} value={filters[name]} onChange={set(name)}>
      <option value="">{all}</option>
      {options.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
    </select>
  );
  const same = (values, text = (value) => value) => values.map((value) => [value, text(value)]);

  return (
    <section className="panel">
      <h2>{t("dumpLog")}</h2>
      {error && <p className="field-error" role="alert">{error}</p>}
      {!log && !error && <Loading />}
      {log && (
        <>
          <div className="filters dump-filters">
            <label>{t("fromDate")} <input type="date" value={filters.from} max={filters.to || undefined} onChange={set("from")} /></label>
            <label>{t("toDate")} <input type="date" value={filters.to} min={filters.from || undefined} onChange={set("to")} /></label>
            {choice("truck", t("allTrucks"), same(log.options.trucks))}
            {choice("driver", t("allDrivers"), same(log.options.drivers))}
            {choice("type", t("allTypes"), same(TYPES, typeText))}
            {choice("site", t("allSites"), same(log.options.sites, siteText))}
            {choice("state", t("showAll"), [["confirmed", t("confirmed")], ["waiting", t("notConfirmed")]])}
            {Object.values(filters).some(Boolean) && <button className="button" onClick={() => setFilters(NONE)}>{t("clearFilters")}</button>}
          </div>
          <p role="status"><strong>{t("dumpTotal", { n: log.count, x: log.litres })}</strong></p>
          {log.items.length === 0 ? <Empty Icon={PackageOpen} text={t("dumpEmpty")} /> : (
            <div className="table-wrap rows">
              <table className="card-table">
                <thead><tr>{["time", "truck", "driverName", "site", "wasteType", "estimatedVolume", "confirmedBy"].map((key) => <th key={key}>{t(key)}</th>)}</tr></thead>
                <tbody>
                  {log.items.map((item) => (
                    <tr key={item.number}>
                      <td data-label={t("time")}>{formatTime(item.at)}</td>
                      <td data-label={t("truck")}><span dir="ltr">{item.plate}</span></td>
                      <td data-label={t("driverName")}>{item.driverName ?? "-"}</td>
                      <td data-label={t("site")}>{siteText(item.site)}</td>
                      <td data-label={t("wasteType")}>
                        <span>{TYPES.filter((type) => item.types[type] > 0).map((type) => <span key={type} className="type-line">{typeText(type)}: {t("litres", { x: item.types[type] })}</span>)}</span>
                      </td>
                      <td data-label={t("estimatedVolume")}><strong>{t("litres", { x: item.litres })}</strong></td>
                      <td data-label={t("confirmedBy")}>
                        {item.confirmedAt
                          ? <span><Check size={16} aria-hidden="true" /> {item.confirmedBy === "gps" ? "GPS" : item.confirmedBy}</span>
                          : <span><Hourglass size={16} aria-hidden="true" /> {t("notConfirmed")}</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
}
