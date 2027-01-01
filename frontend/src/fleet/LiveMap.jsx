// The live map of the handler: who is on duty and where, their stops, and the High dustbins that nobody has.
import { useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import { MapPin, MapPinOff, UserRoundX } from "lucide-react";
import { useData } from "../services/DataContext.jsx";
import { formatTime } from "../services/format.js";
import { createMap, pin, popup } from "../services/mapTools.js";
import { whyWaiting } from "../services/reasons.js";
import { t, tp, tv } from "../i18n/index.js";
import CallDriver from "./CallDriver.jsx";
import { useFleet } from "./FleetContext.jsx";
import { lastSeen, onLiveMap } from "./fleet.js";
import HandoverDialog from "./HandoverDialog.jsx";

const isAway = (driver) => !driver.isOnline || driver.isSilent;
const seenText = (driver) => t("lastSeen", { time: formatTime(lastSeen(driver)) });

export default function LiveMap({ depot }) {
  const { bins } = useData();
  const { fleet, waiting } = useFleet();
  const [handover, setHandover] = useState(null); // the ID of a driver while the window is open
  const box = useRef(null);
  const map = useRef(null);
  const layer = useRef(null);
  const fitted = useRef("");

  const drivers = useMemo(() => onLiveMap(fleet, bins), [fleet, bins]);
  const urgent = waiting.filter((bin) => bin.priority === "High");

  useEffect(() => {
    map.current = createMap(box.current, depot);
    layer.current = L.layerGroup().addTo(map.current);
    return () => { map.current.remove(); fitted.current = ""; };
  }, []);

  useEffect(() => {
    let openId = null; // drawing again closes the pop-up
    layer.current.eachLayer((item) => { if (item.isPopupOpen()) openId = item.options.markerId; });
    layer.current.clearLayers();
    const points = [[depot.latitude, depot.longitude]];
    const add = (id, { latitude, longitude }, icon, text, zIndexOffset = 0) => {
      if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return;
      points.push([latitude, longitude]);
      const marker = L.marker([latitude, longitude], { markerId: id, icon, zIndexOffset }).bindPopup(popup(text), { autoPan: id !== openId }).addTo(layer.current);
      if (id === openId) marker.openPopup();
    };
    const binText = (bin) => `${bin.id}, ${tp(bin.location)}, ${bin.fillPercentage}%, ${tv(bin.priority)}`;

    add("depot", depot, pin("D", "depot", 34), t("depot"));
    for (const { driver, letter, stops } of drivers) {
      stops.forEach((bin, index) => add(bin.id, bin, pin(`${letter}${index + 1}`, bin.priority.toLowerCase(), 32), `${binText(bin)} · ${driver.name}`, 500));
      add(driver.id, { latitude: driver.lat, longitude: driver.lng }, pin(letter, isAway(driver) ? "driver away" : "driver", 36), `${driver.name} · ${seenText(driver)}`, 1000);
    }
    for (const bin of urgent) add(bin.id, bin, pin("!", "high waits", 32), `${binText(bin)} · ${t("waitingHigh")}`, 700);

    // Zoom only when somebody or something is new, not whenever a truck moves.
    const key = [...drivers.map((item) => item.driver.id), ...drivers.flatMap((item) => item.stops.map((bin) => bin.id)).concat(urgent.map((bin) => bin.id)).sort()].join();
    if (key !== fitted.current) {
      map.current.fitBounds(points, { padding: [30, 30], maxZoom: 15, animate: false });
      fitted.current = key;
    }
  }, [drivers, waiting, depot]);

  return (
    <div className="map-layout">
      <div className="route-map">
        <div ref={box} className="route-map-canvas" dir="ltr" role="region" aria-label={t("liveMap")} />
        <ul className="map-legend">
          <li><span className="route-pin driver" aria-hidden="true">A</span> {t("roleDriver")}</li>
          <li><span className="route-pin high" aria-hidden="true">A1</span> {t("stop")}</li>
          <li><span className="route-pin high waits" aria-hidden="true">!</span> {t("waitingHigh")}</li>
          <li><span className="route-pin depot" aria-hidden="true">D</span> {t("depot")}</li>
        </ul>
      </div>
      <aside className="panel live-list">
        <h2>{t("liveMap")}</h2>
        {drivers.length === 0 && <p className="muted">{t("whyNoDriver")}</p>}
        <ul>
          {drivers.map(({ driver, letter, stops }) => (
            <li key={driver.id}>
              <p className="live-name"><span className={`route-pin driver ${isAway(driver) ? "away" : ""}`} aria-hidden="true">{letter}</span> <strong>{driver.name}</strong> {!driver.isOnline && <span className="badge">{t("dutyOff")}</span>}{driver.isSilent && <span className="badge alert">{t("connectionLost")}</span>}</p>
              <p className="cell-note">
                {driver.gpsLive ? <MapPin size={14} aria-label="GPS" /> : <MapPinOff size={14} aria-label={t("gpsOff")} />} {seenText(driver)}
              </p>
              {stops.length === 0 ? <p className="cell-note">{t("stops", { x: 0 })}</p> : (
                <ol className="live-stops">
                  {stops.map((bin, index) => (
                    <li key={bin.id}><span className={`route-pin ${bin.priority.toLowerCase()}`} aria-hidden="true">{letter}{index + 1}</span> <span><strong>{bin.id}</strong> {tp(bin.location)}</span> <span className="number">{bin.fillPercentage}%</span></li>
                  ))}
                </ol>
              )}
              <div className="button-row">
                <CallDriver driver={driver} />
                {stops.length > 0 && <button className="button" onClick={() => setHandover(driver.id)}><UserRoundX size={17} aria-hidden="true" /> {t("handOver")}</button>}
              </div>
            </li>
          ))}
        </ul>
        <h2>{t("waitingHigh")} ({urgent.length})</h2>
        <ul className="live-waiting">
          {urgent.map((bin) => (
            <li key={bin.id}>
              <p><strong>{bin.id}</strong> {tp(bin.location)} <span className="number">{bin.fillPercentage}%</span></p>
              <p className="cell-note">{whyWaiting(fleet, bin.id)}</p>
            </li>
          ))}
        </ul>
      </aside>
      {handover && <HandoverDialog driverId={handover} onClose={() => setHandover(null)} />}
    </div>
  );
}
