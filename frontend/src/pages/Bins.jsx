import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowDown, ArrowUp, ArrowUpDown, Eye, Pencil, Plus, QrCode, Search, SearchX, Trash2 } from "lucide-react";
import BinForm from "../components/BinForm.jsx";
import ConfirmDialog from "../components/ConfirmDialog.jsx";
import { FlagLabels, isNotYetFull } from "../components/SensorFlags.jsx";
import { OverdueLabel, PriorityLabel, SensorState, StatusLabel } from "../components/Labels.jsx";
import { Empty } from "../components/States.jsx";
import { formatTime, fullText } from "../services/format.js";
import { useData } from "../services/DataContext.jsx";
import { deleteBin } from "../services/api.js";
import { sortForDriver } from "../services/collectionOrder.js";
import { useDriverLocation } from "../services/useDriverLocation.js";
import { t, tv, tp } from "../i18n/index.js";

export default function Bins() {
  const { bins, settings, run } = useData();
  const [form, setForm] = useState(null); // null, "new" or the bin being edited
  const [deleting, setDeleting] = useState(null);
  const driver = useDriverLocation();

  // Search, sort and the priority/status filters set by the dashboard cards
  // are kept in the page address.
  const [params, setParams] = useSearchParams();
  const search = params.get("search") ?? "";
  const priority = params.get("priority") ?? "";
  const status = params.get("status") ?? "";
  const sort = params.get("sort") ?? "";
  const setParam = (name, value) => {
    const next = new URLSearchParams(params);
    if (value) next.set(name, value);
    else next.delete(name);
    setParams(next, { replace: true });
  };

  const words = search.trim().toLowerCase();
  // Default order: High, Medium, Low, and the closest to the driver first in each.
  const shown = sortForDriver(bins, driver.position).filter(
    (bin) =>
      (bin.id.toLowerCase().includes(words) || bin.location.toLowerCase().includes(words) || tp(bin.location).toLowerCase().includes(words)) &&
      (!priority || bin.priority === priority) &&
      (!status || bin.status === status)
  );
  if (sort === "high") shown.sort((a, b) => b.fillPercentage - a.fillPercentage);
  if (sort === "low") shown.sort((a, b) => a.fillPercentage - b.fillPercentage);

  const nextSort = { "": "high", high: "low", low: "" }[sort];
  const SortIcon = { "": ArrowUpDown, high: ArrowDown, low: ArrowUp }[sort];

  return (
    <>
      <header className="page-header">
        <h1>{t("dustbins")}</h1>
        <div className="button-row">
          <Link className="button" to="/qr-codes"><QrCode size={18} aria-hidden="true" /> {t("qrCodes")}</Link>
          <button className="button primary" onClick={() => setForm("new")}>
            <Plus size={18} aria-hidden="true" /> {t("addBin")}
          </button>
        </div>
      </header>

      <div className="filters">
        <label className="search">
          <Search size={18} aria-hidden="true" />
          <input
            type="search" placeholder={t("searchBins")} aria-label={t("searchBins")}
            value={search} onChange={(event) => setParam("search", event.target.value)}
          />
        </label>
        <span className="muted">
          {t("showing", { shown: shown.length, total: bins.length })}
          {priority && ` · ${t("priority")}: ${tv(priority)}`}
          {status && ` · ${tv(status)}`}
        </span>
        {(priority || status) && <button className="button" onClick={() => setParams({})}>{t("showAll")}</button>}
      </div>

      <div className="filters">
        <label className="driver-location">
          {t("driver")}
          <select value={driver.choice} onChange={(e) => driver.choose(e.target.value)}>
            <option value="depot">{t("depot")}</option>
            <option value="gps">{t("gps")}</option>
            <optgroup label={t("atBin")}>
              {bins.map((bin) => <option key={bin.id} value={bin.id}>{tp(bin.location)} ({bin.id})</option>)}
            </optgroup>
          </select>
        </label>
        <span className="muted">
          {driver.locating
            ? t("locating")
            : sort
              ? t("sortedFill")
              : t("sortedPriority")}
        </span>
      </div>

      {shown.length === 0 ? (
        <div className="panel">
          {bins.length === 0 ? (
            <Empty Icon={Trash2} text={t("noBins")} />
          ) : (
            <Empty Icon={SearchX} text={t("noMatch")}>
              <button className="button" onClick={() => setParams({})}>{t("clearFilters")}</button>
            </Empty>
          )}
        </div>
      ) : (
        <div className="table-wrap rows">
          <table className="card-table bins-table">
            <thead>
              <tr>
                <th>{t("id")}</th>
                <th>{t("location")}</th>
                <th aria-sort={{ "": "none", high: "descending", low: "ascending" }[sort]}>
                  <button className="sort" onClick={() => setParam("sort", nextSort)}>
                    {t("fillLevel")} <SortIcon size={15} aria-hidden="true" />
                  </button>
                </th>
                <th>{t("priority")}</th>
                <th>{t("distance")}</th>
                <th>{t("status")}</th>
                <th>{t("lastUpdated")}</th>
                <th><span className="hidden-label">{t("actions")}</span></th>
              </tr>
            </thead>
            <tbody>
              {shown.map((bin) => (
                <tr key={bin.id}>
                  <td data-label={t("id")}><Link to={`/bins/${bin.id}`}>{bin.id}</Link></td>
                  <td data-label={t("location")}><span>{tp(bin.location)} <SensorState sensor={bin.sensor} /><small className="cell-note">{t(`waste_${bin.wasteType}`)}</small></span></td>
                  <td data-label={t("fillLevel")}>
                    <span className="fill-cell">
                      <span className="number">{bin.fillPercentage}%</span>
                      <span className="fill-bar" aria-hidden="true">
                        <i className={`priority-fill ${bin.priority.toLowerCase()}`} style={{ width: `${bin.fillPercentage}%` }} />
                      </span>
                      <small className="cell-note">{t("fullAt")}: {fullText(bin)}</small>
                    </span>
                  </td>
                  <td data-label={t("priority")}><span><PriorityLabel priority={bin.priority} /> <OverdueLabel bin={bin} /> <FlagLabels bin={bin} /></span></td>
                  <td data-label={t("distance")} className="number">{t("km", { x: bin.distance.toFixed(1) })}</td>
                  <td data-label={t("status")}><span><StatusLabel status={bin.status} />{isNotYetFull(bin) && <small className="cell-note">{t("notYetFull")}</small>}</span></td>
                  <td data-label={t("lastUpdated")}>{formatTime(bin.lastUpdated)}</td>
                  <td className="actions">
                    <Link className="icon-button" to={`/bins/${bin.id}`} aria-label={`${t("view")} ${bin.id}`} title={t("view")}><Eye size={18} /></Link>
                    <button className="icon-button" onClick={() => setForm(bin)} aria-label={`${t("edit")} ${bin.id}`} title={t("edit")}><Pencil size={18} /></button>
                    <button className="icon-button" onClick={() => setDeleting(bin)} aria-label={`${t("delete")} ${bin.id}`} title={t("delete")}><Trash2 size={18} /></button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {form && <BinForm bin={form === "new" ? null : form} onClose={() => setForm(null)} />}
      {deleting && (
        <ConfirmDialog
          title={t("deleteAsk", { id: deleting.id })}
          text={t("deleteText", { id: `${deleting.id} (${tp(deleting.location)})` })}
          action={t("delete")}
          onConfirm={() => run(() => deleteBin(deleting.id), t("deletedToast", { id: deleting.id }))}
          onClose={() => setDeleting(null)}
        />
      )}
    </>
  );
}
