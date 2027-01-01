// The only screen of a driver: duty switch, their own stops and their own map.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, CircleCheck, Coffee, Hourglass, Languages, LogOut, MapPin, MapPinOff, Navigation, Siren, TriangleAlert, WifiOff, Truck } from "lucide-react";
import logo from "../assets/logo-white.png";
import CapacityBar from "../components/CapacityBar.jsx";
import ChecklistDialog from "../components/ChecklistDialog.jsx";
import ConfirmDialog from "../components/ConfirmDialog.jsx";
import Countdown from "../components/Countdown.jsx";
import { OverdueLabel, PriorityLabel } from "../components/Labels.jsx";
import MapsRoute from "../components/MapsRoute.jsx";
import ProblemDialog from "../components/ProblemDialog.jsx";
import StopWorkDialog from "../components/StopWorkDialog.jsx";
import RouteMap from "../components/RouteMap.jsx";
import { Empty, Loading } from "../components/States.jsx";
import Toast from "../components/Toast.jsx";
import VoiceGuide from "../components/VoiceGuide.jsx";
import * as api from "../services/api.js";
import { formatTime } from "../services/format.js";
import { useAuth } from "../services/AuthContext.jsx";
import { useData } from "../services/DataContext.jsx";
import { placesOf } from "../services/mapsRoute.js";
import { usePending } from "../services/usePending.js";
import { useLocationSharing } from "../services/LocationContext.jsx";
import { pointOf } from "../fleet/fleet.js";
import { LANGUAGES, t, tp } from "../i18n/index.js";

const POSITION_EVERY = 30_000; // milliseconds
const WHY_STOP = ["breakdown", "accident", "health", "fuel", "other"];
const WHY_OFF_DUTY = ["breakdown", "accident", "health", "fuel", "shiftEnded", "other"];
const CHECKLIST_TEXT = { waiting: "checklistWaits", rejected: "checklistRejected", approved: "checklistApproved" };
const PAUSE_AFTER_COLLECT = 800; // milliseconds, so a double tap never collects the next stop too

const directions = ({ latitude, longitude }) =>
  `https://www.google.com/maps/dir/?api=1&destination=${latitude},${longitude}&travelmode=driving`;

export default function DriverPage({ language, onChangeLanguage }) {
  const { ready, error, refresh } = useData();
  const { logout } = useAuth();
  const languageName = LANGUAGES.find(({ code }) => code === language)?.native ?? "English";
  return (
    <div className="driver-page">
      <header className="driver-bar">
        <img src={logo} alt="" width="40" height="40" />
        <strong>CivicLoop</strong>
        <button onClick={onChangeLanguage} aria-label={`${t("changeLanguage")}: ${languageName}`} title={t("changeLanguage")}>
          <Languages size={20} aria-hidden="true" /> {languageName}
        </button>
        <button onClick={logout}><LogOut size={20} aria-hidden="true" /> {t("logOut")}</button>
      </header>
      <main>
        {error && (
          <div className="banner" role="alert">
            <span>{error}{ready && ` ${t("outOfDate")}`}</span>
            <button className="button" onClick={refresh}>{t("tryAgain")}</button>
          </div>
        )}
        {!ready && !error && <Loading />}
        {ready && <MyRoute language={language} />}
      </main>
      <Toast />
    </div>
  );
}

// Says whether GPS works. If not: a button to turn it on. If that does not help, how to allow it.
function GpsStatus() {
  const { status, position, blocked, share } = useLocationSharing();
  const [tried, setTried] = useState(false);
  if (position) return <p className="muted"><MapPin size={16} aria-hidden="true" /> {t("gpsOn")}</p>;

  const help = status === "insecure" ? "gpsInsecure" : blocked ? "gpsBlocked" : status === "unavailable" ? "gpsUnavailable" : null;
  return (
    <div className="gps-off">
      <p><MapPinOff size={16} aria-hidden="true" /> {t("gpsOff")}</p>
      <div role="status">{help && (tried || status === "insecure") && <p className="muted">{t(help)}</p>}</div>
      {status !== "insecure" && (
        <button className="button" onClick={() => { setTried(true); share(); }}><MapPin size={18} aria-hidden="true" /> {t("turnOnGps")}</button>
      )}
    </div>
  );
}

// onCollect is left out while the driver is off duty.
function StopButtons({ bin, busy, onCollect, onProblem, primary }) {
  return (
    <div className="stop-actions">
      <a className="button" href={directions(bin)} target="_blank" rel="noreferrer" aria-label={`${t("navigate")}: ${bin.id}`}>
        <Navigation size={18} aria-hidden="true" /> {t("navigate")}
      </a>
      {onCollect && (
        <button
          className={primary ? "button primary" : "button"} disabled={busy}
          aria-label={`${t("markCollected")}: ${bin.id}`} onClick={() => onCollect(bin)}
        >
          <Check size={18} aria-hidden="true" /> {t("markCollected")}
        </button>
      )}
      {onProblem && (
        <button className="button link-like" disabled={busy} aria-label={`${t("cantCollect")}: ${bin.id}`} onClick={() => onProblem(bin)}>
          <TriangleAlert size={18} aria-hidden="true" /> {t("cantCollect")}
        </button>
      )}
    </div>
  );
}

// Why the last "Mark as collected" of this stop did not count.
function Rejected({ check }) {
  if (!check) return null;
  if (!check.note && check.reason === "stillFull") return <p className="field-error" role="status">{t("rejectedNote", { x: check.level })}</p>;
  return <p className="field-error" role="status">{t("rejectedByHandler")}{check.note && <><br />{t("reason")}: <bdi>{check.note}</bdi></>}</p>;
}

function StopName({ bin, number }) {
  return (
    <>
      <span className={`route-pin ${bin.priority.toLowerCase()}`}>{number}</span>
      <span className="stop-name">
        <strong>{tp(bin.location)}</strong>
        <span>{bin.id} · <span className="number">{bin.fillPercentage}%</span> · {t(`waste_${bin.wasteType}`)}</span>
        <OverdueLabel bin={bin} />
      </span>
      <PriorityLabel priority={bin.priority} />
    </>
  );
}

function MyRoute({ language }) {
  const { driver, plate, stops: allStops, checks, rejected, done, depot, load, nextTrip, laterTrips, mustUnload, unloadAskedAt, problems, checklist, messages, error, run, refresh, setToast } = useData();
  const { position } = useLocationSharing();
  const [route, setRoute] = useState(null); // filled in by RouteMap
  const [busy, setBusy] = useState(false);
  const [problemAt, setProblemAt] = useState(null); // the stop of the "Can't collect" window
  const synced = useCallback((n, refused) => {
    setToast(refused.length > 0 ? { text: refused[0].message, isError: true } : { text: t("syncedToast", { n }) });
    refresh();
  }, [setToast, refresh]);
  const { pending, act, takeBack } = usePending(driver.id, synced);
  const [far, setFar] = useState(null); // { bin, distanceM } while the driver is asked to confirm
  const [stopping, setStopping] = useState(false); // the "I can't continue" window
  const [checkingTruck, setCheckingTruck] = useState(false); // the shift checklist
  const [leaving, setLeaving] = useState(false); // the window that asks why the driver goes off duty
  // Said without a connection: the backend does not know it yet, but there is nothing more to collect.
  const hasStopped = pending.some((action) => action.kind === "stop");
  const isOnline = driver.isOnline && !hasStopped;
  // A stop that is being checked stays locked to this driver, but there is nothing left to do there.
  // Neither is there at a stop that waits for a connection or for the handler.
  const isPending = (id) => pending.some((action) => action.binId === id);
  const active = allStops.filter((bin) => bin.status === "Collection Required");
  const reported = active.filter((bin) => problems[bin.id] && !isPending(bin.id));
  const stopKey = active.filter((bin) => !problems[bin.id] && !isPending(bin.id)).map((bin) => bin.id).join();
  const stops = useMemo(() => stopKey.split(",").map((id) => allStops.find((bin) => bin.id === id)).filter(Boolean), [allStops, stopKey]);
  const checking = allStops.filter((bin) => bin.status !== "Collection Required");
  const total = done.length + allStops.length;
  const [next, ...later] = stops;

  // The route for Google Maps. Waste that is not checked or not sent yet is in the truck too.
  const isWaiting = (kind) => pending.some((action) => action.kind === kind);
  const places = placesOf({ stops, laterTrips, depot, hasLoad: load.collectedL > 0 || checking.length > 0 || isWaiting("collect") });
  const away = new Set([...checking, ...reported].map((bin) => bin.id).concat(pending.map((action) => action.binId)));

  // While on duty, this device's position goes to the backend: at once, then every 30 seconds.
  const latest = useRef(position);
  latest.current = position;
  const hasGps = Boolean(position);
  useEffect(() => {
    if (!isOnline || !hasGps) return;
    const save = () => { if (latest.current) api.saveMyPosition(latest.current).catch(() => {}); };
    save();
    const timer = setInterval(save, POSITION_EVERY);
    return () => clearInterval(timer);
  }, [isOnline, hasGps]);

  const onMap = useMemo(() => ({ id: driver.id, name: driver.name, ...pointOf(driver), stops }), [driver, stops]);

  // why: { type, note } when going off duty
  async function setDuty(wanted, why) {
    setBusy(true);
    await run(() => api.setMyDuty(wanted, position, why), t(wanted ? "dutyOn" : "dutyOff"));
    setBusy(false);
  }

  // Everything OK: on duty at once. Otherwise the page shows that the handler must decide.
  async function sendChecklist(answers) {
    setBusy(true);
    let saved = null;
    await run(async () => (saved = await api.sendChecklist(answers)), (answer) => t(answer.state === "waiting" ? "checklistWaits" : "passed"));
    setBusy(false);
    if (saved?.isUsable) await setDuty(true);
  }
  const waitsForHandler = !isOnline && checklist?.state === "waiting";

  // GPS at the depot is the proof. Otherwise the handler confirms.
  async function unload() {
    setBusy(true);
    await run(() => act("unload", null, { ...position }), (answer) => t(answer.unloaded ? "unloadDone" : answer.pending ? "pendingToast" : "unloadWaits"));
    setBusy(false);
  }

  async function collect(bin, confirmed) {
    setBusy(true);
    const pause = new Promise((resolve) => setTimeout(resolve, PAUSE_AFTER_COLLECT));
    try {
      const answer = await act("collect", bin.id, { ...position, confirmed });
      setToast({
        text: answer.pending ? t("pendingToast") : t("checkingToast", { id: bin.id }), seconds: answer.undoSeconds ?? 10,
        action: { label: t("undo"), onClick: () => (answer.pending ? takeBack(bin.id) : undo(bin)) },
      });
    } catch (problem) {
      if (problem.code === "farAway") setFar({ bin, distanceM: problem.distanceM });
      else setToast({ text: problem.message, isError: true });
    }
    await Promise.all([refresh(), pause]); // also after an error: the handler may have moved this stop
    setBusy(false);
  }

  const onCollect = isOnline ? (bin) => collect(bin) : undefined;

  async function report(details) {
    await run(() => act("problem", problemAt.id, details), (answer) => t(answer.pending ? "pendingToast" : "reportedToast"));
  }

  // Without a connection the handler does not know it yet, so the driver should phone them.
  async function stopWork(why) {
    await run(() => act("stop", null, { ...why, ...position }), (answer) => t(answer.pending ? "notToldYet" : "toldHandler"));
  }

  async function undo(bin) {
    setBusy(true);
    await run(() => api.undoCollect(bin.id), t("undone", { id: bin.id }));
    await refresh();
    setBusy(false);
  }

  return (
    <>
      <div className="top-bar">
        <h1>{t("hello", { name: driver.name })}</h1>
        {!error && <Countdown />}
      </div>

      <div className="duty-line">
        <button
          role="switch" className="duty-switch" aria-checked={isOnline} disabled={busy || hasStopped || waitsForHandler || (!isOnline && !plate)}
          onClick={() => (isOnline ? setLeaving(true) : checklist?.isUsable ? setDuty(true) : setCheckingTruck(true))}
        >
          <i aria-hidden="true" /> {t(isOnline ? "dutyOn" : "dutyOff")}
        </button>
        <p>{plate ? <><Truck size={18} aria-hidden="true" /> <span dir="ltr">{plate}</span></> : t("needTruck")}</p>
        {isOnline && <button className="button cant-continue" onClick={() => setStopping(true)}><Siren size={18} aria-hidden="true" /> {t("cantContinue")}</button>}
      </div>
      {!isOnline && checklist && checklist.state !== "passed" && (
        <div className="driver-message" role="status">
          <p>{t(CHECKLIST_TEXT[checklist.state])}{checklist.reason && <><br />{t("reason")}: <bdi>{checklist.reason}</bdi></>}</p>
        </div>
      )}
      {hasStopped && <p className="banner" role="alert">{t("notToldYet")}</p>}

      {messages.map(({ number, kind, details }) => (
        <div key={number} className="driver-message" role="status">
          <p>{t(`note_${kind}`, details)}</p>
          <button className="button" onClick={() => run(() => api.closeMyMessage(number), t("seen"))}><Check size={18} aria-hidden="true" /> {t("seen")}</button>
        </div>
      ))}

      {/* The stops come first in the page, so a phone shows the next stop at the top and the map
          below. On a wide screen Fleet.css puts the map on the left. */}
      <div className="driver-layout">
        <section className="driver-column" aria-labelledby="my-stops">
          <div className="stops-header">
            <h2 id="my-stops">{t("myStops")}</h2>
            {total > 0 && (
              <>
                <p id="progress-text">{t("progressText", { x: done.length, y: total })}</p>
                <progress aria-labelledby="progress-text" value={done.length} max={total} />
              </>
            )}
          </div>

          <VoiceGuide bin={isOnline ? next : undefined} number={total - stops.length + 1} language={language} />

          {next ? (
            <section className="panel next-stop">
              <h3>{t("nextStop")}</h3>
              <div className="stop-line"><StopName bin={next} number={1} /></div>
              <Rejected check={rejected[next.id]} />
              {!isOnline && <p role="status">{t("offDuty")}</p>}
              <StopButtons bin={next} busy={busy} onCollect={onCollect} onProblem={setProblemAt} primary />
            </section>
          ) : (
            <section className="panel">
              {!isOnline
                ? <Empty Icon={Coffee} text={t("noStopsOff")} />
                : <Empty Icon={CircleCheck} text={done.length > 0 ? `${t("allDone")} ${t("noStopsOn")}` : t("noStopsOn")} />}
            </section>
          )}

          <MapsRoute driverId={driver.id} places={places} away={away} done={new Set(done)} />

          {later.length > 0 && (
            <section className="panel">
              <div className="panel-header"><h3>{t("laterStops")}</h3><span className="number">{later.length}</span></div>
              <ol className="later-stops">
                {later.map((bin, index) => (
                  <li key={bin.id}>
                    <details name="later-stop">
                      <summary className="stop-line">
                        <StopName bin={bin} number={index + 2} />
                        <ChevronDown className="chevron" size={18} aria-hidden="true" />
                      </summary>
                      <Rejected check={rejected[bin.id]} />
                      <StopButtons bin={bin} busy={busy} onCollect={onCollect} onProblem={setProblemAt} />
                    </details>
                  </li>
                ))}
              </ol>
            </section>
          )}

          {pending.length > 0 && (
            <section className="panel" aria-live="polite">
              <div className="panel-header"><h3>{t("pendingTitle")}</h3><span className="number">{pending.length}</span></div>
              <ul className="later-stops">
                {pending.map((action) => (
                  <li key={action.id} className="checking-line">
                    <WifiOff size={20} aria-hidden="true" />
                    <span className="stop-name">
                      <strong>{action.binId ?? plate} · {t({ collect: "markCollected", problem: "cantCollect", unload: "unloaded", stop: "cantContinue" }[action.kind])}</strong>
                      <span>{t("pendingLine")} · {formatTime(action.at, true)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {reported.length > 0 && (
            <section className="panel">
              <div className="panel-header"><h3>{t("reportedTitle")}</h3><span className="number">{reported.length}</span></div>
              <ul className="later-stops">
                {reported.map((bin) => (
                  <li key={bin.id}>
                    <p><strong>{tp(bin.location)}</strong> · {bin.id} · {t(`problem_${problems[bin.id].type}`)}</p>
                    <StopButtons bin={bin} busy={busy} onCollect={onCollect} />
                  </li>
                ))}
              </ul>
            </section>
          )}

          {load.capacityL && (
            <section className={`panel ${mustUnload ? "next-stop" : ""}`}>
              <h3>{t(mustUnload ? "goToDepot" : "myLoad")}</h3>
              <CapacityBar load={load} />
              {nextTrip > 0 && <p>{t("nextTripStops", { n: nextTrip })}</p>}
              {unloadAskedAt && <p role="status">{t("unloadWaits")}</p>}
              {load.collectedL > 0 && !unloadAskedAt && (
                <button className={`button ${mustUnload ? "primary" : ""}`} disabled={busy} onClick={unload}><Truck size={18} aria-hidden="true" /> {t("unloaded")}</button>
              )}
            </section>
          )}

          {checking.length > 0 && (
            <section className="panel" aria-live="polite">
              <div className="panel-header"><h3>{t("checkingTitle")}</h3><span className="number">{checking.length}</span></div>
              <ul className="later-stops">
                {checking.map((bin) => (
                  <li key={bin.id} className="checking-line">
                    <Hourglass size={20} aria-hidden="true" />
                    <span className="stop-name">
                      <strong>{tp(bin.location)}</strong>
                      <span>{bin.id} · {t(checks[bin.id]?.state === "waiting" ? "checkWaiting" : "checkHandler")}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="panel gps-panel"><GpsStatus /></section>
        </section>

        <section className="panel driver-map">
          <div className="panel-header">
            <h2>{t("routeMap")}</h2>
            {route && <span className="number">{t("km", { x: route.distanceKm })}{route.minutes !== null && ` · ${t("minutes", { x: route.minutes })}`}</span>}
          </div>
          <RouteMap bins={stops} depot={depot} me={position} driver={onMap} onRouteReady={setRoute} />
        </section>
      </div>

      {problemAt && <ProblemDialog bin={problemAt} onSend={report} onClose={() => setProblemAt(null)} />}
      {stopping && <StopWorkDialog title={t("cantContinue")} text={t("cantContinueText")} types={WHY_STOP} action={t("tellHandler")} onSend={stopWork} onClose={() => setStopping(false)} />}
      {checkingTruck && <ChecklistDialog mustWait={checklist?.state === "rejected"} onSend={sendChecklist} onClose={() => setCheckingTruck(false)} />}
      {leaving && <StopWorkDialog title={t("offDutyWhy")} types={WHY_OFF_DUTY} action={t("dutyOff")} onSend={(why) => setDuty(false, why)} onClose={() => setLeaving(false)} />}
      {far && (
        <ConfirmDialog
          title={t("farTitle", { id: far.bin.id })}
          text={t("farText", { x: t("km", { x: (far.distanceM / 1000).toFixed(1) }) })}
          action={t("markCollected")}
          onConfirm={() => collect(far.bin, true)}
          onClose={() => setFar(null)}
        />
      )}
    </>
  );
}
