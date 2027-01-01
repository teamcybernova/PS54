// "Assign now" and "Hand over": the pending stops of a driver, fullest first, and the drivers on duty.
// The handler picks one or more of them, sees who would get each stop, and confirms.
import { useEffect, useState } from "react";
import Dialog from "../components/Dialog.jsx";
import { PriorityLabel } from "../components/Labels.jsx";
import * as api from "../services/api.js";
import { useData } from "../services/DataContext.jsx";
import { awayReason, leftLines } from "../services/reasons.js";
import { t, tp } from "../i18n/index.js";
import CallDriver from "./CallDriver.jsx";
import { useFleet } from "./FleetContext.jsx";
import { awayAlerts, receiversFor, stopsToAssign } from "./fleet.js";
import LoadChange from "./LoadChange.jsx";

const MIN_REASON = 3;

export default function HandoverDialog({ driverId, onClose }) {
  const { bins, reviews, setToast, refresh } = useData();
  const { fleet } = useFleet();
  const openAlert = awayAlerts(reviews).find((item) => item.driverId === driverId);
  const [alert] = useState(openAlert); // the one that this window answers, if any
  const [reason, setReason] = useState(alert ? awayReason(alert.details).slice(0, 200) : "");
  const [picked, setPicked] = useState([]); // IDs of drivers
  const [plan, setPlan] = useState(null); // null: nobody is picked, or it is being worked out
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const driver = fleet.drivers.find((item) => item.id === driverId);
  const stops = stopsToAssign(fleet, bins, driverId);
  const receivers = receiversFor(fleet, stops, driverId);
  const chosen = receivers.filter((item) => picked.includes(item.driver.id) && !item.driver.isSilent).map((item) => item.driver.id).sort();
  const nameOf = (id) => fleet.drivers.find((item) => item.id === id)?.name ?? "";
  const isBack = alert && alert.number !== openAlert?.number;

  // The driver came back while this window was open, or the time was up: there is nothing to assign any more.
  useEffect(() => {
    if (!isBack || busy) return;
    if (driver) setToast({ text: `${driver.name}: ${t(driver.isOnline && !driver.isSilent ? "dutyOn" : "autoAssigned")}` });
    onClose();
  }, [isBack, busy]);

  // Asked again when the choice changes, and with every refresh, so the handler never decides about old news.
  useEffect(() => {
    if (chosen.length === 0) { setPlan(null); return; }
    let isOld = false;
    api.previewHandover(driverId, chosen)
      .then((answer) => { if (!isOld) setPlan(answer); })
      .catch((problem) => { if (!isOld) { setPlan(null); setError(problem.message); } });
    return () => { isOld = true; };
  }, [driverId, chosen.join(), fleet]);

  function pick(id) {
    setPicked(picked.includes(id) ? picked.filter((item) => item !== id) : [...picked, id]);
    setPlan(null);
    setError("");
  }

  async function assign(event) {
    event.preventDefault();
    setBusy(true);
    try {
      await api.handOver(driverId, {
        driverIds: chosen, reason: reason.trim(), alert: alert?.number, plan: Object.fromEntries(plan.moves.map((move) => [move.binId, move.driverId])),
      });
      setToast({ text: t("handedOver", { n: plan.moves.length }) });
      onClose();
    } catch (problem) {
      setError(problem.message);
    }
    await refresh();
    setBusy(false);
  }

  const receiverOf = Object.fromEntries((plan?.moves ?? []).map((move) => [move.binId, nameOf(move.driverId)]));
  const stuckOf = Object.fromEntries((plan?.stuck ?? []).map((item) => [item.binId, item]));
  const cannotMove = plan !== null && plan.moves.length === 0;

  if (!driver) return null; // deleted in the meantime
  return (
    <Dialog title={t("handoverOf", { name: driver.name })} onClose={onClose}>
      <form onSubmit={assign}>
        <ul className="handover-list" aria-live="polite">
          {stops.map((bin) => {
            const why = bin.status === "Collection Required" ? stuckOf[bin.id] : { reason: "checked" };
            return (
              <li key={bin.id}>
                <span><strong>{bin.id}</strong> {tp(bin.location)} · <span className="number">{bin.fillPercentage}%</span> <PriorityLabel priority={bin.priority} /></span>
                {receiverOf[bin.id] && <span className="handover-to"><span aria-hidden="true">→</span> {receiverOf[bin.id]}</span>}
                {why && <span className="cell-note">{t("staysWith", { name: driver.name })}{leftLines(why, nameOf).map((line) => <small key={line} className="cell-note">{line}</small>)}</span>}
              </li>
            );
          })}
        </ul>

        <fieldset className="choices receivers">
          <legend>{t("whoGets")}</legend>
          {receivers.length === 0 ? <p className="field-error" role="status">{t("whyNoDriver")}</p> : <p className="muted">{t("pickDrivers")}</p>}
          {receivers.map(({ driver: other, km, freeL }) => (
            <label key={other.id}>
              <input type="checkbox" checked={chosen.includes(other.id)} disabled={busy || other.isSilent} onChange={() => pick(other.id)} />
              <span>
                {other.name}
                <small className="cell-note">
                  {other.isSilent ? t("connectionLost") : (
                    <>
                      {km !== null && <span>{t("nearestStop", { x: t("km", { x: km.toFixed(1) }) })}</span>}
                      <span>{t("freeSpace", { x: t("litres", { x: freeL }) })}</span>
                    </>
                  )}
                </small>
                {!other.isSilent && <LoadChange load={(chosen.includes(other.id) && plan?.loads[other.id]) || other.load} />}
              </span>
            </label>
          ))}
        </fieldset>
        {cannotMove && !error && <p className="field-error" role="status">{t("nobodyCanTake")}</p>}

        <label className="field">
          {t("reason")}
          <textarea rows={2} maxLength={200} required value={reason} onChange={(event) => setReason(event.target.value)} />
        </label>
        {driver.isOnline && <p className="muted">{t("offDutyAfter", { name: driver.name })}</p>}
        {error && <p className="field-error" role="alert">{error}</p>}
        <div className="dialog-buttons">
          <CallDriver driver={driver} />
          <button type="button" className="button" onClick={onClose}>{t("cancel")}</button>
          <button className="button primary" disabled={busy || plan === null || cannotMove || reason.trim().length < MIN_REASON}>{t("assignNow")}</button>
        </div>
      </form>
    </Dialog>
  );
}
