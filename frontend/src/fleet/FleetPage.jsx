// The "Fleet & Duty" page: who is on duty, their routes, and registering trucks and drivers.
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeftRight, Check, KeyRound, Map, MapPin, Pencil, RotateCcw, Trash2 } from "lucide-react";
import ConfirmDialog from "../components/ConfirmDialog.jsx";
import { PriorityLabel } from "../components/Labels.jsx";
import { useData } from "../services/DataContext.jsx";
import * as api from "../services/api.js";
import { formatTime } from "../services/format.js";
import { t, tp } from "../i18n/index.js";
import { useFleet } from "./FleetContext.jsx";
import FleetForms, { EditDriver, EditTruck, MoveStop } from "./FleetForms.jsx";
import { driverOfTruck, routeOf } from "./fleet.js";
import { ft } from "./text.js";

function MoveButton({ id, onClick }) {
  const label = t("moveStop", { id });
  return <button className="icon-button" aria-label={label} title={label} onClick={onClick}><ArrowLeftRight size={17} /></button>;
}

function DriverRow({ driver, busy, onCollect, onEdit, onDelete, onMove, onRelease }) {
  const { bins, run } = useData();
  const { fleet, select } = useFleet();
  const navigate = useNavigate();
  const truck = fleet.trucks.find((item) => item.id === driver.assignedTruckId);
  const { stops, done } = routeOf(fleet, driver.id);
  const total = done.length + stops.length;
  const blocked = !driver.isOnline && !truck;

  const toggle = () => run(() => api.setDuty(driver.id, !driver.isOnline), (result) =>
    result.isOnline
      ? ft("wentOnline", { name: driver.name, n: result.stops })
      : t("wentOffline", { name: driver.name, n: result.stops }));

  return (
    <tr>
      <td data-label={ft("driver")}>
        <div>
          <strong>{driver.name}</strong>
          <small className="cell-note"><KeyRound size={14} aria-hidden="true" /> {driver.username ?? t("noLogin")}</small>
          <span className="driver-tools">
            {driver.isOnline && (
              <button
                className="icon-button" aria-label={ft("showOnMap", { name: driver.name })} title={ft("showOnMap", { name: driver.name })}
                onClick={() => { select(driver.id); navigate("/map"); }}
              >
                <Map size={18} />
              </button>
            )}
            <button className="icon-button" aria-label={`${t("edit")}: ${driver.name}`} title={t("edit")} onClick={onEdit}><Pencil size={18} /></button>
            <button className="icon-button" aria-label={`${t("delete")}: ${driver.name}`} title={t("delete")} onClick={onDelete}><Trash2 size={18} /></button>
          </span>
        </div>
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
          {driver.isOnline && <small className="cell-note"><MapPin size={14} aria-hidden="true" /> {ft(driver.gpsLive ? "gpsLive" : "gpsOff")}</small>}
        </div>
      </td>
      <td data-label={ft("route")} className="route-cell">
        {stops.length === 0 ? <span className="muted">{ft("noStops")}</span> : (
          <ol className="route-stops">
            {stops.map((id) => <li key={id}><strong>{id}</strong> {tp(bins.find((bin) => bin.id === id)?.location ?? "")} <MoveButton id={id} onClick={() => onMove(id)} /></li>)}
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
          ? (
            <div className="stop-buttons">
              <button className="button" disabled={busy} onClick={() => onCollect(stops[0])}><Check size={17} aria-hidden="true" /> {ft("mark", { id: stops[0] })}</button>
              <button className="button" onClick={onRelease}>{t("releaseAll")}</button>
            </div>
          )
          : <span className="muted">-</span>}
      </td>
    </tr>
  );
}

export default function FleetPage() {
  const { run } = useData();
  const { fleet, waiting } = useFleet();
  const [busy, setBusy] = useState(false);
  // { type: "reset", "editDriver", "deleteDriver", "editTruck", "deleteTruck", "move" or "release", item }
  const [dialog, setDialog] = useState(null);
  const close = () => setDialog(null);
  const nobody = !fleet.drivers.some((driver) => driver.isOnline);

  // The handler can do this for a driver, for example when a phone is broken.
  async function collect(id) {
    setBusy(true);
    await run(() => api.setStatus(id, "Collected"), t("collectedToast", { id }));
    setBusy(false);
  }

  return (
    <>
      <header className="page-header">
        <h1>{ft("fleet")}</h1>
        <button className="button" onClick={() => setDialog({ type: "reset" })}><RotateCcw size={17} aria-hidden="true" /> {ft("reset")}</button>
      </header>
      <p className="muted">{ft("intro")}<br />{ft("sample")}</p>

      <section className="panel">
        <h2>{ft("tableTitle")}</h2>
        <div className="table-wrap">
          <table className="bins-table fleet-table">
            <thead>
              <tr>{["driver", "assignedTruck", "duty", "lastGps", "route", "progress", "action"].map((key) => <th key={key}>{ft(key)}</th>)}</tr>
            </thead>
            <tbody>
              {fleet.drivers.map((driver) => (
                <DriverRow
                  key={driver.id} driver={driver} busy={busy} onCollect={collect}
                  onEdit={() => setDialog({ type: "editDriver", item: driver })}
                  onDelete={() => setDialog({ type: "deleteDriver", item: driver })}
                  onMove={(id) => setDialog({ type: "move", item: id })}
                  onRelease={() => setDialog({ type: "release", item: driver })}
                />
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {fleet.toCheck.length > 0 && (
        <section className="panel">
          <h2>{t("toCheck")}</h2>
          <ul className="visit-list check-list">
            {fleet.toCheck.map((stop) => (
              <li key={stop.number}>
                <span><strong>{stop.binId}</strong> {tp(stop.location)} · {stop.driverName}</span>
                <span className="muted">{formatTime(stop.completedAt)}</span>
                <span className="number">{t("km", { x: (stop.distanceM / 1000).toFixed(1) })}</span>
                <button
                  className="button" aria-label={`${t("checked")}: ${stop.binId}`}
                  onClick={() => run(() => api.markChecked(stop.number), t("checked"))}
                >
                  <Check size={17} aria-hidden="true" /> {t("checked")}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="panel">
        <h2>{ft("waiting", { n: waiting.length })}</h2>
        {nobody && waiting.length > 0 && <p role="status">{ft("nobody")}</p>}
        {waiting.length === 0 ? <p className="muted">{ft("waitingNone")}</p> : (
          <ul className="visit-list">
            {waiting.map((bin) => (
              <li key={bin.id}><strong>{bin.id}</strong> {tp(bin.location)}<span className="number">{bin.fillPercentage}%</span> <PriorityLabel priority={bin.priority} />
                {!nobody && <MoveButton id={bin.id} onClick={() => setDialog({ type: "move", item: bin.id })} />}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="panel">
        <h2>{t("trucks")}</h2>
        <ul className="visit-list truck-list">
          {fleet.trucks.map((truck) => (
            <li key={truck.id}>
              <strong dir="ltr">{truck.plate}</strong> <span className="muted">{driverOfTruck(fleet, truck.id)?.name}</span>
              <span className="actions">
                <button className="icon-button" aria-label={`${t("edit")}: ${truck.plate}`} title={t("edit")} onClick={() => setDialog({ type: "editTruck", item: truck })}><Pencil size={18} /></button>
                <button className="icon-button" aria-label={`${t("delete")}: ${truck.plate}`} title={t("delete")} onClick={() => setDialog({ type: "deleteTruck", item: truck })}><Trash2 size={18} /></button>
              </span>
            </li>
          ))}
        </ul>
      </section>

      <FleetForms />

      {dialog?.type === "editDriver" && <EditDriver driver={dialog.item} onClose={close} />}
      {dialog?.type === "editTruck" && <EditTruck truck={dialog.item} onClose={close} />}
      {dialog?.type === "move" && <MoveStop binId={dialog.item} onClose={close} />}
      {dialog?.type === "release" && (
        <ConfirmDialog
          title={t("releaseAll")} text={t("releaseAllText", { name: dialog.item.name })} action={t("releaseAll")}
          onConfirm={() => run(() => api.releaseAllStops(dialog.item.id), t("savedToast", { id: dialog.item.name }))}
          onClose={close}
        />
      )}
      {dialog?.type === "deleteDriver" && (
        <ConfirmDialog
          title={t("deleteItem", { x: dialog.item.name })} text={t("deleteDriverText")} action={t("delete")}
          onConfirm={() => run(() => api.deleteDriver(dialog.item.id), t("deletedToast", { id: dialog.item.name }))}
          onClose={close}
        />
      )}
      {dialog?.type === "deleteTruck" && (
        <ConfirmDialog
          title={t("deleteItem", { x: dialog.item.plate })} text={t("deleteText", { id: dialog.item.plate })} action={t("delete")}
          onConfirm={() => run(() => api.deleteTruck(dialog.item.id), t("deletedToast", { id: dialog.item.plate }))}
          onClose={close}
        />
      )}
      {dialog?.type === "reset" && (
        <ConfirmDialog
          title={ft("resetAsk")} text={`${ft("resetText")} ${t("resetNote")}`} action={ft("reset")}
          onConfirm={() => run(api.resetFleet, ft("resetDone"))}
          onClose={close}
        />
      )}
    </>
  );
}
