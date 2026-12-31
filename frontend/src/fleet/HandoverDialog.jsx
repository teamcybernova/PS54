// "Hand over": shows who would get each stop of a driver, and gives them away after a reason.
import { useEffect, useMemo, useState } from "react";
import { AlarmClock } from "lucide-react";
import Dialog from "../components/Dialog.jsx";
import { PriorityLabel } from "../components/Labels.jsx";
import * as api from "../services/api.js";
import { useData } from "../services/DataContext.jsx";
import { waitingText } from "../services/reasons.js";
import { t, tp } from "../i18n/index.js";
import CallDriver from "./CallDriver.jsx";
import { useFleet } from "./FleetContext.jsx";
import { routeOf } from "./fleet.js";

const MIN_REASON = 3;

// How long until the stops move by themselves. Nothing if that is not running.
export function HandoverCountdown({ driver }) {
  const { handoverMs } = driver;
  const endsAt = useMemo(() => (handoverMs === null ? null : Date.now() + handoverMs), [driver]); // counted from every refresh
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  if (endsAt === null) return null;
  const seconds = Math.max(0, Math.ceil((endsAt - now) / 1000));
  const time = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  return (
    <p className="handover-countdown">
      <AlarmClock size={16} aria-hidden="true" /> <span>{seconds > 0 ? t("autoHandover", { time }) : t("autoHandoverDue")}</span>
    </p>
  );
}

// startReason: filled in already, for example when the driver said why.
export default function HandoverDialog({ driverId, startReason = "", onClose }) {
  const { bins, setToast, refresh } = useData();
  const { fleet } = useFleet();
  const [scope, setScope] = useState("high");
  const [receiverId, setReceiverId] = useState(""); // empty: the best driver
  const [reason, setReason] = useState(startReason);
  const [plan, setPlan] = useState(null); // null while it is being worked out
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const driver = fleet.drivers.find((item) => item.id === driverId);
  const others = fleet.drivers.filter((item) => item.isOnline && item.id !== driverId);
  const nameOf = (id) => fleet.drivers.find((item) => item.id === id)?.name ?? "";
  const { stops } = routeOf(fleet, driverId);
  const binOf = (id) => bins.find((bin) => bin.id === id);

  // Asked again when the choice changes, and with every refresh, so the handler never decides about old news.
  useEffect(() => {
    let isOld = false;
    api.previewHandover(driverId, { scope, driverId: receiverId || undefined })
      .then((answer) => { if (!isOld) setPlan(answer); })
      .catch((problem) => { if (!isOld) { setPlan({ moves: [], stuck: [] }); setError(problem.message); } });
    return () => { isOld = true; };
  }, [driverId, scope, receiverId, fleet]);

  const choose = (change) => (event) => { change(event.target.value); setPlan(null); setError(""); };

  async function assign(event) {
    event.preventDefault();
    setBusy(true);
    try {
      await api.handOver(driverId, {
        scope, driverId: receiverId || undefined, reason: reason.trim(), plan: Object.fromEntries(plan.moves.map((move) => [move.binId, move.driverId])),
      });
      setToast({ text: t("handedOver", { n: plan.moves.length }) });
      onClose();
    } catch (problem) {
      setError(problem.message);
    }
    await refresh();
    setBusy(false);
  }

  const why = (why) => ({ checked: t("beingChecked"), reported: t("whyReported"), notHigh: t("whyNotHigh") }[why] ?? waitingText({ reason: why }));
  const result = new Map([
    ...(plan?.moves ?? []).map((move) => [move.binId, { to: nameOf(move.driverId) }]),
    ...(plan?.stuck ?? []).map((item) => [item.binId, { why: why(item.reason) }]),
  ]);
  const cannotMove = plan !== null && plan.moves.length === 0;

  if (!driver) return null; // deleted in the meantime
  return (
    <Dialog title={t("handoverOf", { name: driver.name })} onClose={onClose}>
      <form onSubmit={assign}>
        <HandoverCountdown driver={driver} />
        <div className="field-pair handover-choices">
          <label className="field">
            {t("whichStops")}
            <select value={scope} onChange={choose(setScope)}>
              <option value="high">{t("onlyHigh")}</option>
              <option value="all">{t("allStops")}</option>
            </select>
          </label>
          <label className="field">
            {t("whoGets")}
            <select value={receiverId} onChange={choose(setReceiverId)}>
              <option value="">{t("bestDriver")}</option>
              {others.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>
        </div>

        <ul className="handover-list" aria-live="polite" aria-busy={plan === null}>
          {stops.map((id) => {
            const { to, why: reasonToStay } = result.get(id) ?? {};
            return (
              <li key={id}>
                <span><strong>{id}</strong> {tp(binOf(id)?.location ?? "")} {binOf(id) && <PriorityLabel priority={binOf(id).priority} />}</span>
                {to && <span className="handover-to"><span aria-hidden="true">→</span> {to}</span>}
                {reasonToStay && <span className="cell-note">{t("staysWith", { name: driver.name })} · {reasonToStay}</span>}
                {!result.has(id) && <span className="cell-note">…</span>}
              </li>
            );
          })}
        </ul>
        {cannotMove && !error && <p className="field-error" role="status">{t("nobodyCanTake")}</p>}

        <label className="field">
          {t("reason")}
          <textarea rows={2} maxLength={200} required value={reason} onChange={(event) => setReason(event.target.value)} />
        </label>
        {driver.isOnline && !cannotMove && <p className="muted">{t("offDutyAfter", { name: driver.name })}</p>}
        {error && <p className="field-error" role="alert">{error}</p>}
        <div className="dialog-buttons">
          <CallDriver driver={driver} />
          <button type="button" className="button" onClick={onClose}>{t("keepWaiting")}</button>
          <button className="button primary" disabled={busy || plan === null || cannotMove || reason.trim().length < MIN_REASON}>{t("assignNow")}</button>
        </div>
      </form>
    </Dialog>
  );
}
