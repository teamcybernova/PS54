// The "Fleet & Duty" page: who is on duty, their routes, and registering trucks and drivers.
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { AlarmClock, ArrowLeftRight, UserRoundX, Check, Clock, KeyRound, ListChecks, Map, MapPin, Pencil, Route, Trash2, Truck, Undo2, UserCheck, Users } from "lucide-react";
import CapacityBar from "../components/CapacityBar.jsx";
import ConfirmDialog from "../components/ConfirmDialog.jsx";
import { OverdueLabel, PriorityLabel, StatusLabel } from "../components/Labels.jsx";
import Menu from "../components/Menu.jsx";
import { Empty } from "../components/States.jsx";
import { useData } from "../services/DataContext.jsx";
import * as api from "../services/api.js";
import { formatTime } from "../services/format.js";
import { whyWaiting } from "../services/reasons.js";
import { t, tp } from "../i18n/index.js";
import { useFleet } from "./FleetContext.jsx";
import FleetForms, { EditDriver, EditTruck, MoveStop } from "./FleetForms.jsx";
import CallDriver from "./CallDriver.jsx";
import { driverOfTruck, routeOf } from "./fleet.js";
import HandoverDialog from "./HandoverDialog.jsx";
import { ft } from "./text.js";

function MoveButton({ id, onClick }) {
  return (
    <button className="button small" aria-label={`${t("reassign")}: ${id}`} title={t("moveStop", { id })} onClick={onClick}>
      <ArrowLeftRight size={16} aria-hidden="true" /> {t("reassign")}
    </button>
  );
}

// The four numbers at the top.
function Summary() {
  const { collections } = useData();
  const { fleet, waiting } = useFleet();
  const online = fleet.drivers.filter((driver) => driver.isOnline).length;
  const assigned = Object.values(fleet.routes).reduce((sum, { stops }) => sum + stops.length, 0);
  const cards = [
    { label: t("driversOnline"), value: `${online}/${fleet.drivers.length}`, Icon: UserCheck },
    { label: t("assignedStops"), value: assigned, Icon: Route },
    { label: t("waitingBins"), value: waiting.length, Icon: Clock, tone: waiting.length > 0 ? "medium" : "" },
    { label: t("collectedToday"), value: collections.collectedToday ?? "-", Icon: ListChecks },
  ];
  return (
    <section className="cards fleet-summary" aria-label={ft("fleet")}>
      {cards.map(({ label, value, Icon, tone = "" }) => (
        <div key={label} className={`card plain ${tone}`}>
          <Icon size={22} aria-hidden="true" />
          <strong dir="ltr">{value}</strong>
          <span className="label">{label}</span>
        </div>
      ))}
    </section>
  );
}

function DriverRow({ driver, onDialog }) {
  const { bins, run } = useData();
  const { fleet, select } = useFleet();
  const navigate = useNavigate();
  const truck = fleet.trucks.find((item) => item.id === driver.assignedTruckId);
  const { stops, done } = routeOf(fleet, driver.id);
  const total = done.length + stops.length;
  const binOf = (id) => bins.find((bin) => bin.id === id);
  const isChecked = (id) => ["Verifying", "Partly collected"].includes(binOf(id)?.status);
  const checked = stops.filter(isChecked).length;
  const blocked = !driver.isOnline && !truck;

  const toggle = () => run(() => api.setDuty(driver.id, !driver.isOnline), (result) =>
    result.isOnline
      ? ft("wentOnline", { name: driver.name, n: result.stops })
      : t("wentOffline", { name: driver.name, n: result.stops }));

  return (
    <tr className={driver.isOnline ? undefined : "offline"}>
      <th scope="row">
        <strong>{driver.name}</strong>
        <span className="plate"><Truck size={16} aria-label={ft("assignedTruck")} /> {truck ? <span dir="ltr">{truck.plate}</span> : ft("noTruck")}</span>
        {driver.username
          ? <small className="cell-note"><KeyRound size={14} aria-hidden="true" /> <span dir="ltr">{driver.username}</span></small>
          : (
            <span className="no-login">
              <span className="badge">{t("noLogin")}</span>
              <button className="button small" aria-label={`${t("createLogin")}: ${driver.name}`} onClick={() => onDialog("createLogin", driver)}>
                <KeyRound size={16} aria-hidden="true" /> {t("createLogin")}
              </button>
            </span>
          )}
      </th>
      <td data-label={ft("duty")}>
        <div>
          <button
            role="switch" className="duty-switch" aria-checked={driver.isOnline} aria-label={ft("dutyOf", { name: driver.name })}
            disabled={blocked} title={blocked ? ft("giveTruck") : undefined} onClick={toggle}
          >
            <i aria-hidden="true" /> {ft(driver.isOnline ? "online" : "offline")}
          </button>
          {blocked && <small className="cell-note">{ft("giveTruck")}</small>}
          {driver.isSilent && <span className="badge alert">{t("connectionLost")}</span>}
        </div>
      </td>
      <td data-label={ft("lastGps")}>
        <div>
          {driver.area ? tp(driver.area) : `${driver.lat.toFixed(4)}, ${driver.lng.toFixed(4)}`}
          <small className="cell-note">{formatTime(driver.lastSeenAt)}</small>
          {driver.isOnline && <small className="cell-note"><MapPin size={14} aria-hidden="true" /> {ft(driver.gpsLive ? "gpsLive" : "gpsOff")}</small>}
        </div>
      </td>
      <td data-label={ft("route")} className="route-cell">
        {total > 0 && (
          <span className="fill-cell" title={ft("progress")}>
            <span className="number">{done.length}/{total}</span>
            <span className="fill-bar" aria-hidden="true"><i className="route-done" style={{ width: `${(done.length / total) * 100}%` }} /></span>
          </span>
        )}
        {truck && <CapacityBar load={driver.load} />}
        {driver.isOnline && <small className="cell-note">{t("shiftLine", { n: driver.load.stopsLeft - stops.length + checked, x: driver.load.minutes, y: driver.shiftMinutes })}</small>}
        {stops.length === 0 ? <span className="muted">{ft("noStops")}</span> : (
          <ol className="route-stops">
            {stops.map((id, index) => (
              <li key={id}>
                <span className="number">{index + 1}.</span>
                <span>
                  <strong>{id}</strong> {tp(binOf(id)?.location ?? "")}
                  <OverdueLabel bin={binOf(id) ?? {}} />
                  {isChecked(id) && <small className="cell-note"><StatusLabel status={binOf(id).status} /></small>}
                </span>
                <MoveButton id={id} onClick={() => onDialog("move", id)} />
              </li>
            ))}
          </ol>
        )}
        {fleet.nextTrips[driver.id]?.map((trip, index) => (
          <small key={trip.join()} className="cell-note">{t("tripPlan", { n: index + 2, x: trip.join(", ") })}</small>
        ))}
      </td>
      <td className="actions">
        <div className="row-actions">
          {stops.length > 0 && (
            <button className="button hand-over" aria-label={`${t("handOver")}: ${driver.name}`} onClick={() => onDialog("handover", driver)}>
              <UserRoundX size={17} aria-hidden="true" /> {t("handOver")}
            </button>
          )}
          <CallDriver driver={driver} />
          <Menu
            label={t("manage")} name={driver.name}
            items={[
              driver.isOnline && { label: t("routeMap"), Icon: Map, onClick: () => { select(driver.id); navigate("/map"); } },
              { label: t("edit"), Icon: Pencil, onClick: () => onDialog("editDriver", driver) },
              driver.load.collectedL > 0 && { label: t("confirmUnloaded"), Icon: Truck, onClick: () => run(() => api.confirmUnloaded(truck.id), t("unloadedToast", { id: truck.plate })) },
              driver.isOnline && { label: t("newShift"), Icon: AlarmClock, onClick: () => run(() => api.startNewShift(driver.id), t("savedToast", { id: driver.name })) },
              stops.length > 0 && { label: t("releaseAll"), Icon: Undo2, onClick: () => onDialog("release", driver) },
              { label: t("delete"), Icon: Trash2, danger: true, onClick: () => onDialog("deleteDriver", driver) },
            ]}
          />
        </div>
      </td>
    </tr>
  );
}

export default function FleetPage() {
  const { bins, run } = useData();
  const { fleet, waiting } = useFleet();
  // { type: "createLogin", "editDriver", "deleteDriver", "editTruck", "deleteTruck", "move", "handover" or "release", item }
  const [dialog, setDialog] = useState(null);
  const open = (type, item) => setDialog({ type, item });
  const close = () => setDialog(null);
  const nobody = !fleet.drivers.some((driver) => driver.isOnline);
  const onlineFirst = [...fleet.drivers].sort((a, b) => b.isOnline - a.isOnline);

  // The dustbins that lose their driver, for the questions before releasing and deleting.
  // Releasing leaves out the ones that are being checked.
  const stopsOf = (driver, releasing) => {
    const stops = routeOf(fleet, driver.id).stops.filter((id) => !releasing || bins.find((bin) => bin.id === id)?.status === "Collection Required");
    return stops.length > 0 && `${t("assignedStops")}: ${stops.join(", ")}`;
  };

  return (
    <>
      <header className="page-header"><h1>{ft("fleet")}</h1></header>
      <p className="muted">{ft("intro")}<br />{ft("sample")}</p>

      <Summary />

      <section className="panel">
        <h2>{ft("tableTitle")}</h2>
        {fleet.drivers.length === 0 ? <Empty Icon={Users} text={t("nothingYet")} /> : (
          <div className="table-wrap rows">
            <table className="card-table fleet-table">
              <thead>
                <tr>{["driver", "duty", "lastGps", "route", "action"].map((key) => <th key={key}>{ft(key)}</th>)}</tr>
              </thead>
              <tbody>
                {onlineFirst.map((driver) => <DriverRow key={driver.id} driver={driver} onDialog={open} />)}
              </tbody>
            </table>
          </div>
        )}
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
        {waiting.length === 0 ? <Empty text={ft("waitingNone")} /> : (
          <ul className="visit-list waiting-list">
            {waiting.map((bin) => (
              <li key={bin.id}>
                <span>
                  <strong>{bin.id}</strong> {tp(bin.location)}
                  <small className="cell-note">{whyWaiting(fleet, bin.id)}</small>
                </span>
                <span className="number">{bin.fillPercentage}%</span> <PriorityLabel priority={bin.priority} /> <OverdueLabel bin={bin} />
                {bin.onHold
                  ? <button className="button small" aria-label={`${t("endHold")}: ${bin.id}`} onClick={() => run(() => api.endHold(bin.id), t("savedToast", { id: bin.id }))}>{t("endHold")}</button>
                  : !nobody && <MoveButton id={bin.id} onClick={() => open("move", bin.id)} />}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="panel">
        <h2>{t("trucks")}</h2>
        {fleet.trucks.length === 0 ? <Empty Icon={Truck} text={t("nothingYet")} /> : (
          <ul className="visit-list truck-list">
            {fleet.trucks.map((truck) => (
              <li key={truck.id}>
                <span><strong dir="ltr">{truck.plate}</strong> <span className="muted">{driverOfTruck(fleet, truck.id)?.name}</span>
                  <small className="cell-note">{truck.capacityL ? `${t(`type_${truck.type ?? "other"}`)} · ${t("litres", { x: truck.capacityL })}` : t("needsVolume")}</small>
                  <small className="cell-note">{t("accepts")}: {truck.accepts.map((type) => t(`waste_${type}`)).join(", ")}</small>
                </span>
                <span className="button-row">
                  <button className="button small" aria-label={`${t("edit")}: ${truck.plate}`} onClick={() => open("editTruck", truck)}><Pencil size={16} aria-hidden="true" /> {t("edit")}</button>
                  <button className="button small" aria-label={`${t("delete")}: ${truck.plate}`} onClick={() => open("deleteTruck", truck)}><Trash2 size={16} aria-hidden="true" /> {t("delete")}</button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <FleetForms />

      {dialog?.type === "createLogin" && <EditDriver driver={dialog.item} loginOnly onClose={close} />}
      {dialog?.type === "editDriver" && <EditDriver driver={dialog.item} onClose={close} />}
      {dialog?.type === "editTruck" && <EditTruck truck={dialog.item} onClose={close} />}
      {dialog?.type === "move" && <MoveStop binId={dialog.item} onClose={close} />}
      {dialog?.type === "handover" && <HandoverDialog driverId={dialog.item.id} onClose={close} />}
      {dialog?.type === "release" && (
        <ConfirmDialog
          title={t("releaseAll")} text={t("releaseAllText", { name: dialog.item.name })} detail={stopsOf(dialog.item, true)} action={t("releaseAll")}
          onConfirm={() => run(() => api.releaseAllStops(dialog.item.id), t("savedToast", { id: dialog.item.name }))}
          onClose={close}
        />
      )}
      {dialog?.type === "deleteDriver" && (
        <ConfirmDialog
          title={t("deleteItem", { x: dialog.item.name })} text={t("deleteDriverText")} detail={stopsOf(dialog.item)} action={t("delete")}
          onConfirm={() => run(() => api.deleteDriver(dialog.item.id), t("deletedToast", { id: dialog.item.name }))}
          onClose={close}
        />
      )}
      {dialog?.type === "deleteTruck" && (
        <ConfirmDialog
          title={t("deleteItem", { x: dialog.item.plate })} text={t("deleteText", { id: dialog.item.plate })} action={t("delete")}
          detail={driverOfTruck(fleet, dialog.item.id) && `${t("roleDriver")}: ${driverOfTruck(fleet, dialog.item.id).name}`}
          onConfirm={() => run(() => api.deleteTruck(dialog.item.id), t("deletedToast", { id: dialog.item.plate }))}
          onClose={close}
        />
      )}
    </>
  );
}
