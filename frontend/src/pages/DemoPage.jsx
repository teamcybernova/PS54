// Demo mode: plays a short story with invented data. The backend only calculates it (demoService.js), and
// everything else happens on this page, so nothing real can change.
import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { Check, CircleAlert, CircleCheck, FlaskConical, Pause, Play, RotateCcw, Truck } from "lucide-react";
import L from "leaflet";
import BinGauge from "../components/BinGauge.jsx";
import { PriorityLabel, StatusLabel } from "../components/Labels.jsx";
import { Loading } from "../components/States.jsx";
import * as api from "../services/api.js";
import { createMap, pin } from "../services/mapTools.js";
import { t } from "../i18n/index.js";

const STEPS = ["fill", "assign", "collect", "verify", "done"];

function DemoMap({ depot, frame }) {
  const box = useRef(null);
  const map = useRef(null);
  const layer = useRef(null);
  useEffect(() => {
    map.current = createMap(box.current, depot);
    map.current.fitBounds([...frame.bins.map((bin) => [bin.latitude, bin.longitude]), ...frame.drivers.map((driver) => [driver.lat, driver.lng])], { padding: [40, 40], animate: false });
    layer.current = L.layerGroup().addTo(map.current);
    return () => map.current.remove();
  }, []);
  useEffect(() => {
    layer.current.clearLayers();
    const driver = frame.drivers.find((item) => item.id === frame.route?.driverId);
    const target = frame.bins.find((bin) => bin.id === frame.focus);
    if (driver) L.polyline([[driver.lat, driver.lng], [target.latitude, target.longitude]], { className: "route-line", weight: 4, dashArray: "6 8" }).addTo(layer.current);
    for (const bin of frame.bins) L.marker([bin.latitude, bin.longitude], { icon: pin(bin.id.slice(-1), bin.priority.toLowerCase(), 32), title: `${bin.id}: ${bin.fillPercentage}%`, alt: bin.id }).addTo(layer.current);
    for (const item of frame.drivers) L.marker([item.lat, item.lng], { icon: pin(item.id.slice(-1), "me-demo", 30), title: item.name, alt: item.name, zIndexOffset: 500 }).addTo(layer.current);
  }, [frame]);
  return <div className="route-map"><div ref={box} className="route-map-canvas demo-map" dir="ltr" role="region" aria-label={t("liveMap")} /></div>;
}

function Steps({ frame }) {
  const now = STEPS.indexOf(frame.step);
  const driver = frame.drivers.find((item) => item.id === frame.route?.driverId);
  const details = {
    assign: driver?.name,
    verify: frame.readings.length > 0 && `${frame.readings.map((level) => `${level}%`).join(", ")}${frame.result ? `: ${t("resVerified")}` : ""}`,
  };
  return (
    <ol className="demo-steps">
      {STEPS.map((step, index) => (
        <li key={step} className={index === now ? "now" : index < now ? "past" : ""} aria-current={index === now ? "step" : undefined}>
          <span className="demo-number" aria-hidden="true">{index < now ? <Check size={16} /> : index + 1}</span>
          <span><strong>{t(`demo_${step}`)}</strong>{index <= now && details[step] && <small className="cell-note">{details[step]}</small>}</span>
        </li>
      ))}
    </ol>
  );
}

function Story({ demo, autoPlay }) {
  const [index, setIndex] = useState(0);
  const [isPlaying, setPlaying] = useState(autoPlay);
  const frame = demo.frames[index];
  const isLast = index === demo.frames.length - 1;

  useEffect(() => {
    if (!isPlaying) return;
    if (isLast) return setPlaying(false);
    const timer = setTimeout(() => setIndex(index + 1), frame.ms);
    return () => clearTimeout(timer);
  }, [index, isPlaying]);

  const again = () => { setIndex(0); setPlaying(true); };
  const cards = [
    [t("highPriority"), frame.stats.high, "high", Truck], [t("mediumPriority"), frame.stats.medium, "medium", CircleAlert],
    [t("lowPriority"), frame.stats.low, "low", CircleCheck], [t("dayCollected"), frame.stats.collected, "", Check],
  ];
  return (
    <>
      <div className="button-row">
        {isPlaying
          ? <button className="button primary" onClick={() => setPlaying(false)}><Pause size={18} aria-hidden="true" /> {t("pause")}</button>
          : !isLast && <button className="button primary" onClick={() => setPlaying(true)}><Play size={18} aria-hidden="true" /> {t("play")}</button>}
        <button className={isLast ? "button primary" : "button"} onClick={again}><RotateCcw size={18} aria-hidden="true" /> {t("demoAgain")}</button>
      </div>
      <p className="hidden-label" role="status">{t(`demo_${frame.step}`)}</p>

      <section className={`cards ${frame.step === "done" ? "demo-updated" : ""}`} aria-label={t("dashboard")}>
        {cards.map(([label, value, tone, Icon]) => (
          <div key={label} className={`card ${tone}`}><Icon size={22} aria-hidden="true" /><strong>{value}</strong><span className="label">{label}</span></div>
        ))}
      </section>

      <div className="demo-layout">
        <section className="panel"><Steps frame={frame} /></section>
        <DemoMap depot={demo.depot} frame={frame} />
      </div>

      <section className="panel">
        <ul className="line-up">
          {frame.bins.map((bin) => (
            <li key={bin.id}>
              <div className={`demo-bin ${bin.id === frame.focus ? "focus" : ""}`}>
                <BinGauge fill={bin.fillPercentage} priority={bin.priority} />
                <strong>{bin.fillPercentage}%</strong>
                <PriorityLabel priority={bin.priority} />
                <span>{bin.id}</span>
                <small>{t(`waste_${bin.wasteType}`)}</small>
                <StatusLabel status={bin.status} />
              </div>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

export default function DemoPage() {
  const autoPlay = Boolean(useLocation().state?.play); // after the button on the dashboard
  const [demo, setDemo] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => { api.getDemo().then(setDemo, (problem) => setError(problem.message)); }, []);
  return (
    <>
      <header className="page-header"><h1>{t("demo")}</h1></header>
      <p className="demo-banner" role="note"><FlaskConical size={22} aria-hidden="true" /> <strong>{t("demoBanner")}</strong></p>
      {error && <p className="field-error" role="alert">{error}</p>}
      {!demo && !error && <Loading />}
      {demo && <Story demo={demo} autoPlay={autoPlay} />}
    </>
  );
}
