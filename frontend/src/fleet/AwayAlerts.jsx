// Drivers who are away with dustbins to collect. A new alert opens a pop-up with a sound. After it is
// closed, a red message stays on top of every page until the driver is back or the dustbins are assigned.
// Both count down to the automatic assignment. The backend does it, also when this page is closed.
import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Siren, UserCheck } from "lucide-react";
import Dialog from "../components/Dialog.jsx";
import { playAlarm } from "../services/alarm.js";
import * as api from "../services/api.js";
import { useData } from "../services/DataContext.jsx";
import { formatTime } from "../services/format.js";
import { awayReason, leftLines } from "../services/reasons.js";
import { t } from "../i18n/index.js";
import CallDriver from "./CallDriver.jsx";
import { useFleet } from "./FleetContext.jsx";
import { awayAlerts } from "./fleet.js";
import HandoverDialog from "./HandoverDialog.jsx";

const ASK_EVERY = 3000; // milliseconds. The other data is loaded less often.
const CLOSED_KEY = "closedAlerts"; // so loading the page again does not repeat the pop-up

// The time until the automatic assignment.
function Countdown({ alert }) {
  const endsAt = useMemo(() => Date.now() + alert.msLeft, [alert]); // a new alert object arrives with every refresh
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const seconds = Math.ceil((endsAt - now) / 1000);
  if (alert.msLeft === 0 && alert.details.left) return null; // it was tried: LeftBins says what happened
  return (
    <span className="away-countdown" role="timer">
      {seconds > 0 ? t("autoAssignIn", { x: `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}` }) : t("autoAssignNow")}
    </span>
  );
}

// The dustbins that the automatic assignment could not move, with the reasons. The same reason is said once.
function LeftBins({ left }) {
  const { fleet } = useFleet();
  const nameOf = (id) => fleet.drivers.find((driver) => driver.id === id)?.name ?? id;
  const groups = {}; // the reasons -> the dustbins
  for (const item of left) (groups[leftLines(item, nameOf).join("\n")] ??= []).push(item.binId);
  return (
    <ul className="away-left">
      <li>{t("autoAssignLeft")}</li>
      {Object.entries(groups).map(([lines, ids]) => (
        <li key={lines}><strong>{ids.join(", ")}</strong>{lines.split("\n").map((line) => <small key={line}>{line}</small>)}</li>
      ))}
    </ul>
  );
}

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
          {pending > 0 && alert.msLeft !== null && <Countdown alert={alert} />}
        </span>
      </p>
      {pending > 0 && details.left?.length > 0 && <LeftBins left={details.left} />}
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
  const checklists = reviews.checklists.map((check) => check.number).join(); // shown by Checklists.jsx
  const fresh = alerts.filter((alert) => !closed.includes(alert.number));

  useEffect(() => {
    const timer = setInterval(async () => {
      const answer = await api.getUrgentAlerts().catch(() => null);
      if (answer && (answer.numbers.join() !== numbers || answer.checklists.join() !== checklists)) refresh();
    }, ASK_EVERY);
    return () => clearInterval(timer);
  }, [numbers, checklists, refresh]);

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
