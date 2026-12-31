// The only screen of a driver: duty switch, their own stops and their own map.
import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Languages, LogOut, MapPin, Truck } from "lucide-react";
import logo from "../assets/logo-white.png";
import ConfirmDialog from "../components/ConfirmDialog.jsx";
import Countdown from "../components/Countdown.jsx";
import { PriorityLabel } from "../components/Labels.jsx";
import RouteMap from "../components/RouteMap.jsx";
import Toast from "../components/Toast.jsx";
import * as api from "../services/api.js";
import { useAuth } from "../services/AuthContext.jsx";
import { useData } from "../services/DataContext.jsx";
import { useLocationSharing } from "../services/LocationContext.jsx";
import { pointOf } from "../fleet/fleet.js";
import { t, tp } from "../i18n/index.js";

const POSITION_EVERY = 30_000; // milliseconds

export default function DriverPage({ onChangeLanguage }) {
  const { ready, error, refresh } = useData();
  const { logout } = useAuth();
  return (
    <div className="driver-page">
      <header className="driver-bar">
        <img src={logo} alt="" width="44" height="44" />
        <strong>CivicLoop</strong>
        <button onClick={onChangeLanguage} aria-label={t("changeLanguage")} title={t("changeLanguage")}><Languages size={22} aria-hidden="true" /></button>
        <button onClick={logout}><LogOut size={20} aria-hidden="true" /> {t("logOut")}</button>
      </header>
      <main>
        {error && (
          <div className="banner" role="alert">
            <span>{error}{ready && ` ${t("outOfDate")}`}</span>
            <button className="button" onClick={refresh}>{t("tryAgain")}</button>
          </div>
        )}
        {!ready && !error && <p className="muted">{t("loading")}</p>}
        {ready && <MyRoute />}
      </main>
      <Toast />
    </div>
  );
}

function MyRoute() {
  const { driver, plate, stops, done, depot, error, run, refresh, setToast } = useData();
  const { position } = useLocationSharing();
  const [route, setRoute] = useState(null); // filled in by RouteMap
  const [busy, setBusy] = useState(false);
  const [far, setFar] = useState(null); // { bin, distanceM } while the driver is asked to confirm
  const { isOnline } = driver;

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

  async function toggleDuty() {
    setBusy(true);
    await run(() => api.setMyDuty(!isOnline, position), t(isOnline ? "dutyOff" : "dutyOn"));
    setBusy(false);
  }

  async function collect(bin, confirmed) {
    setBusy(true);
    try {
      await api.collectStop(bin.id, position, confirmed);
      setToast({ text: t("collectedToast", { id: bin.id }) });
    } catch (problem) {
      if (problem.code === "farAway") setFar({ bin, distanceM: problem.distanceM });
      else setToast({ text: problem.message, isError: true });
    }
    await refresh(); // also after an error: the handler may have moved this stop
    setBusy(false);
  }

  return (
    <>
      <div className="top-bar">
        <h1>{t("hello", { name: driver.name })}</h1>
        {!error && <Countdown />}
      </div>

      <section className="panel duty-panel">
        <button
          role="switch" className="duty-switch" aria-checked={isOnline} disabled={busy || (!isOnline && !plate)}
          onClick={toggleDuty}
        >
          <i aria-hidden="true" /> {t(isOnline ? "dutyOn" : "dutyOff")}
        </button>
        <p>{plate ? <><Truck size={18} aria-hidden="true" /> <span dir="ltr">{plate}</span></> : t("needTruck")}</p>
        {isOnline && <p className="muted"><MapPin size={16} aria-hidden="true" /> {t(position ? "gpsOn" : "gpsOff")}</p>}
      </section>

      <div className="driver-layout">
        <section className="panel">
          <div className="panel-header">
            <h2>{t("myStops")}</h2>
            <span className="number">{done.length}/{done.length + stops.length}</span>
          </div>
          {stops.length === 0 ? <p className="muted">{t(isOnline ? "noStopsOn" : "noStopsOff")}</p> : (
            <ol className="my-stops">
              {stops.map((bin, index) => (
                <li key={bin.id}>
                  <span className={`route-pin ${bin.priority.toLowerCase()}`}>{index + 1}</span>
                  <div>
                    <strong>{tp(bin.location)}</strong>
                    <span>{bin.id} · <span className="number">{bin.fillPercentage}%</span></span>
                  </div>
                  <PriorityLabel priority={bin.priority} />
                  <button
                    className={index === 0 ? "button primary" : "button"} disabled={busy}
                    aria-label={`${t("markCollected")}: ${bin.id}`} onClick={() => collect(bin)}
                  >
                    <Check size={18} aria-hidden="true" /> {t("markCollected")}
                  </button>
                </li>
              ))}
            </ol>
          )}
        </section>

        <section className="panel">
          <div className="panel-header">
            <h2>{t("routeMap")}</h2>
            {route && <span>{t("km", { x: route.distanceKm })}</span>}
          </div>
          <RouteMap bins={stops} depot={depot} me={position} driver={onMap} onRouteReady={setRoute} />
        </section>
      </div>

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
