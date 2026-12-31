// Drivers who are away with dustbins to collect. A new alert opens a pop-up with a sound. After it is
// closed, a red message stays on top of every page until the driver is back or the dustbins are assigned.
import { useEffect, useRef, useState } from "react";
import { Check, Siren, UserCheck } from "lucide-react";
import Dialog from "../components/Dialog.jsx";
import { playAlarm } from "../services/alarm.js";
import * as api from "../services/api.js";
import { useData } from "../services/DataContext.jsx";
import { formatTime } from "../services/format.js";
import { awayReason } from "../services/reasons.js";
import { t } from "../i18n/index.js";
import CallDriver from "./CallDriver.jsx";
import { useFleet } from "./FleetContext.jsx";
import { awayAlerts } from "./fleet.js";
import HandoverDialog from "./HandoverDialog.jsx";

const ASK_EVERY = 3000; // milliseconds. The other data is loaded less often.
const CLOSED_KEY = "closedAlerts"; // so loading the page again does not repeat the pop-up

// The text and the buttons, for the pop-up and for the red message.
function Alert({ alert, onAssign }) {
  const { run } = useData();
  const { fleet } = useFleet();
  const { number, driverId, driverName, details, pending, createdAt } = alert;
  const driver = fleet.drivers.find((item) => item.id === driverId);
  return (
    <>
      <p>
        <Siren size={20} aria-hidden="true" />
        <span>
          {pending > 0 ? t("awayMessage", { name: driverName, n: pending }) : t("alert_cantContinue", { name: driverName })}
          <small className="away-cause">{awayReason(details)} · {formatTime(createdAt)}</small>
        </span>
      </p>
      <div className="button-row">
        {driver && <CallDriver driver={driver} />}
        {pending > 0
          ? <button className="button primary" aria-label={`${t("assignNow")}: ${driverName}`} onClick={() => onAssign(driverId)}><UserCheck size={17} aria-hidden="true" /> {t("assignNow")}</button>
          : <button className="button" aria-label={`${t("seen")}: ${driverName}`} onClick={() => run(() => api.markAlertSeen(number), t("seen"))}><Check size={17} aria-hidden="true" /> {t("seen")}</button>}
      </div>
    </>
  );
}

export default function AwayAlerts() {
  const { reviews, refresh } = useData();
  const [assigning, setAssigning] = useState(null); // the ID of a driver while that window is open
  const [closed, setClosed] = useState(() => JSON.parse(sessionStorage.getItem(CLOSED_KEY) ?? "[]"));
  const heard = useRef(new Set(closed));
  const alerts = awayAlerts(reviews);
  const numbers = alerts.map((alert) => alert.number).join();
  const fresh = alerts.filter((alert) => !closed.includes(alert.number));

  useEffect(() => {
    const timer = setInterval(async () => {
      const answer = await api.getUrgentAlerts().catch(() => null);
      if (answer && answer.numbers.join() !== numbers) refresh();
    }, ASK_EVERY);
    return () => clearInterval(timer);
  }, [numbers, refresh]);

  useEffect(() => {
    const isNew = fresh.some((alert) => !heard.current.has(alert.number));
    fresh.forEach((alert) => heard.current.add(alert.number));
    if (isNew) playAlarm();
  }, [numbers]);

  function closePopup() {
    const all = alerts.map((alert) => alert.number);
    sessionStorage.setItem(CLOSED_KEY, JSON.stringify(all));
    setClosed(all);
  }
  const assign = (driverId) => { closePopup(); setAssigning(driverId); };

  return (
    <>
      <div className="help-banners">
        {alerts.map((alert) => <div key={alert.number} className="banner"><Alert alert={alert} onAssign={assign} /></div>)}
      </div>
      {assigning && <HandoverDialog driverId={assigning} onClose={() => setAssigning(null)} />}
      {!assigning && fresh.length > 0 && (
        <Dialog title={t("driverOffline")} onClose={closePopup}>
          <div role="alert" className="away-popup">
            {fresh.map((alert) => <section key={alert.number}><Alert alert={alert} onAssign={assign} /></section>)}
          </div>
          <div className="dialog-buttons"><button className="button" onClick={closePopup}>{t("dismiss")}</button></div>
        </Dialog>
      )}
    </>
  );
}
