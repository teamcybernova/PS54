// The "Fleet & Duty" page: who is on duty, their routes, and registering trucks and drivers.
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Check, Map, MapPin, RotateCcw } from "lucide-react";
import ConfirmDialog from "../components/ConfirmDialog.jsx";
import { PriorityLabel } from "../components/Labels.jsx";
import { useData } from "../services/DataContext.jsx";
import { setStatus } from "../services/api.js";
import { formatTime } from "../services/format.js";
import { t, tp } from "../i18n/index.js";
import { useFleet } from "./FleetContext.jsx";
import FleetForms from "./FleetForms.jsx";
import { routeOf } from "./dispatch.js";
import { ft } from "./text.js";

const GPS_TEXT = { shared: "gpsLive", asking: "gpsFinding" };

function DriverRow({ driver, busy, onCollect }) {
  const { bins, setToast } = useData();
  const { fleet, gpsStatus, setDuty, followGps, select } = useFleet();
  const navigate = useNavigate();
  const truck = fleet.trucks.find((item) => item.id === driver.assignedTruckId);
  const { stops, done } = routeOf(fleet, driver.id);
  const total = done.length + stops.length;
  const hasGps = fleet.gpsDriverId === driver.id;
  const blocked = !driver.isOnline && !truck;

  function toggle() {
    const othersOnline = fleet.drivers.some((item) => item.isOnline && item.id !== driver.id);
    const result = setDuty(driver.id, !driver.isOnline);
    if (result.error) return setToast({ text: ft(result.error), isError: true });
    setToast({
      text: driver.isOnline
        ? ft(othersOnline ? "wentOffline" : "wentOfflineWaiting", { name: driver.name, n: stops.length })
        : ft("wentOnline", { name: driver.name, n: result.stops }),
    });
  }

  return (
    <tr>
      <td data-label={ft("driver")}>
        <span className="driver-name">
          <strong>{driver.name}</strong>
          {driver.isOnline && (
            <button
              className="icon-button" aria-label={ft("showOnMap", { name: driver.name })} title={ft("showOnMap", { name: driver.name })}
              onClick={() => { select(driver.id); navigate("/map"); }}
            >
              <Map size={18} />
            </button>
          )}
        </span>
      </td>
      <td data-label={ft("assignedTruck")} className="plate">{truck?.plate ?? <span className="muted">{ft("noTruck")}</span>}</td>
      <td data-label={ft("duty")}>
        <button
          role="switch" className="duty-switch" aria-checked={driver.isOnline} aria-label={ft("dutyOf", { name: driver.name })}
          disabled={blocked} title={blocked ? ft("giveTruck") : undefined} onClick={toggle}
        >
          <i aria-hidden="true" /> {ft(driver.isOnline ? "online" : "offline")}
        </button>
        {blocked && <small className="cell-note">{ft("giveTruck")}</small>}
      </td>
      <td data-label={ft("lastGps")}>
        <div>
          {driver.area ? tp(driver.area) : `${driver.lat.toFixed(4)}, ${driver.lng.toFixed(4)}`}
          <small className="cell-note">{formatTime(driver.lastSeenAt)}</small>
          {driver.isOnline && (hasGps
            ? <small className="cell-note"><MapPin size={14} aria-hidden="true" /> {ft(GPS_TEXT[gpsStatus] ?? "gpsOff")}</small>
            : <button className="link-button" onClick={() => followGps(driver.id)}>{ft("useGps")}</button>)}
        </div>
      </td>
      <td data-label={ft("route")} className="route-cell">
        {stops.length === 0 ? <span className="muted">{ft("noStops")}</span> : (
          <ol className="route-stops">
            {stops.map((id) => <li key={id}><strong>{id}</strong> {tp(bins.find((bin) => bin.id === id)?.location ?? "")}</li>)}
          </ol>
        )}
      </td>
      <td data-label={ft("progress")}>
        <span className="fill-cell">
          <span className="number">{done.length}/{total}</span>
          <span className="fill-bar" aria-hidden="true"><i className="route-done" style={{ width: `${total ? (done.length / total) * 100 : 0}%` }} /></span>
        </span>
      </td>
      <td data-label={ft("action")}>
        {stops.length > 0
          ? <button className="button" disabled={busy} onClick={() => onCollect(stops[0])}><Check size={17} aria-hidden="true" /> {ft("mark", { id: stops[0] })}</button>
          : <span className="muted">-</span>}
      </td>
    </tr>
  );
}

export default function FleetPage() {
  const { run, setToast } = useData();
  const { fleet, waiting, reset } = useFleet();
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const nobody = !fleet.drivers.some((driver) => driver.isOnline);

  // The backend empties the dustbin. The new dustbin data then moves the stop to "done".
  async function collect(id) {
    setBusy(true);
    await run(() => setStatus(id, "Collected"), t("collectedToast", { id }));
    setBusy(false);
  }

  return (
    <>
      <header className="page-header">
        <h1>{ft("fleet")}</h1>
        <button className="button" onClick={() => setAsking(true)}><RotateCcw size={17} aria-hidden="true" /> {ft("reset")}</button>
      </header>
      <p className="muted">{ft("intro")}<br />{ft("sample")}</p>

      <section className="panel">
        <h2>{ft("tableTitle")}</h2>
        <div className="table-wrap">
          <table className="bins-table fleet-table">
            <thead>
              <tr>{["driver", "assignedTruck", "duty", "lastGps", "route", "progress", "action"].map((key) => <th key={key}>{ft(key)}</th>)}</tr>
            </thead>
            <tbody>{fleet.drivers.map((driver) => <DriverRow key={driver.id} driver={driver} busy={busy} onCollect={collect} />)}</tbody>
          </table>
        </div>
      </section>

      <section className="panel">
        <h2>{ft("waiting", { n: waiting.length })}</h2>
        {nobody && waiting.length > 0 && <p role="status">{ft("nobody")}</p>}
        {waiting.length === 0 ? <p className="muted">{ft("waitingNone")}</p> : (
          <ul className="visit-list">
            {waiting.map((bin) => (
              <li key={bin.id}><strong>{bin.id}</strong> {tp(bin.location)}<span className="number">{bin.fillPercentage}%</span> <PriorityLabel priority={bin.priority} /></li>
            ))}
          </ul>
        )}
      </section>

      <FleetForms />

      {asking && (
        <ConfirmDialog
          title={ft("resetAsk")} text={ft("resetText")} action={ft("reset")}
          onConfirm={() => { reset(); setToast({ text: ft("resetDone") }); }}
          onClose={() => setAsking(false)}
        />
      )}
    </>
  );
}
