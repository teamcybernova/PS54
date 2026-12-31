// Member 3: map and route. The route logic is in ../services/planRoute.js
import { useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import "./RouteMap.css";
import { planRoute, routeLength } from "../services/planRoute.js";
import { ft } from "../fleet/text.js";
import { distanceKm } from "../services/collectionOrder.js";
import { t, tv, tp } from "../i18n/index.js";

// Text the app's language files do not have. Other languages show English.
const TEXT = {
  en: {
    include: "Also collect Medium bins",
    note: "Suggested collection order. Lines and distance are straight-line, not by road, and include the return to the depot.",
    skipped: "Left out (bad coordinates):",
    here: "You are here",
    showMe: "Show my location",
  },
  hi: {
    include: "मध्यम कूड़ेदान भी शामिल करें",
    note: "सुझाया गया संग्रहण क्रम। रेखाएँ और दूरी सीधी हैं, सड़क के अनुसार नहीं, और डिपो पर वापसी शामिल है।",
    skipped: "शामिल नहीं (गलत निर्देशांक):",
    here: "आप यहाँ हैं",
    showMe: "मेरा स्थान दिखाएँ",
  },
  mr: {
    include: "मध्यम कचराकुंड्याही घ्या",
    note: "सुचवलेला संकलन क्रम. रेषा आणि अंतर सरळ आहेत, रस्त्यानुसार नाहीत, आणि डेपोवर परतणे धरले आहे.",
    skipped: "वगळले (चुकीचे निर्देशांक):",
    here: "तुम्ही इथे आहात",
    showMe: "माझे स्थान दाखवा",
  },
};

const NEARBY_KM = 30; // a user further away than this does not change the first view

// kind is "depot", "me", "driver" or a priority in small letters. RouteMap.css has the colours.
const pin = (label, kind, size) =>
  L.divIcon({
    className: "",
    html: `<span class="route-pin ${kind}" style="width:${size}px;height:${size}px">${label}</span>`,
    iconSize: [size, size],
  });

// Built as a text node, so a location name can never run as HTML.
const popup = (text) => Object.assign(document.createElement("span"), { textContent: text });

// driver: { id, name, latitude, longitude, stops } shows that driver's route instead of the suggested one.
export default function RouteMap({ bins, depot, me, driver, onRouteReady }) {
  const [includeMedium, setIncludeMedium] = useState(false);
  const box = useRef(null);
  const map = useRef(null);
  const layer = useRef(null);
  const meMarker = useRef(null);
  const fitted = useRef("");

  const route = useMemo(() => {
    if (!driver) return planRoute(depot, bins, includeMedium);
    return { order: driver.stops, skipped: [], distanceKm: Math.round(routeLength(driver, driver.stops, depot) * 10) / 10 };
  }, [depot, bins, includeMedium, driver]);
  const text = TEXT[document.documentElement.lang] ?? TEXT.en;

  // Create the map once.
  useEffect(() => {
    map.current = L.map(box.current).setView([depot.latitude, depot.longitude], 13);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(map.current);
    layer.current = L.layerGroup().addTo(map.current);
    return () => {
      map.current.remove();
      meMarker.current = null;
      fitted.current = "";
    };
  }, []);

  // The user's own location. The route still starts at the depot.
  useEffect(() => {
    if (!me) {
      meMarker.current?.remove();
      meMarker.current = null;
      return;
    }
    const place = [me.latitude, me.longitude];
    if (meMarker.current) return void meMarker.current.setLatLng(place);
    meMarker.current = L.marker(place, { icon: pin("", "me", 24), zIndexOffset: 1000 })
      .bindPopup(popup(text.here)).addTo(map.current);
    if (distanceKm(depot, me) <= NEARBY_KM) map.current.fitBounds(map.current.getBounds().extend(place));
  }, [me, depot, text]);

  // Redraw markers and route whenever the data changes.
  useEffect(() => {
    // Remember the open pop-up, because redrawing removes it.
    let openId = null;
    layer.current.eachLayer((item) => { if (item.isPopupOpen()) openId = item.options.binId; });
    layer.current.clearLayers();
    const end = [depot.latitude, depot.longitude];
    const start = driver ? [driver.latitude, driver.longitude] : end;
    const stops = route.order.map((bin) => [bin.latitude, bin.longitude]);
    const drawable = bins.filter((bin) => Number.isFinite(bin.latitude) && Number.isFinite(bin.longitude));

    if (stops.length) {
      L.polyline([start, ...stops, end], { className: "route-line", weight: 5 }).addTo(layer.current);
    }
    L.marker(end, { icon: pin("D", "depot", 34) }).bindPopup(popup(t("depot"))).addTo(layer.current);
    if (driver) {
      const marker = L.marker(start, { binId: driver.id, icon: pin("🚚", "driver", 34), zIndexOffset: 1100 })
        .bindPopup(popup(driver.name), { autoPan: driver.id !== openId }).addTo(layer.current);
      if (driver.id === openId) marker.openPopup();
    }

    for (const bin of drawable) {
      const number = route.order.findIndex((stop) => stop.id === bin.id) + 1;
      const marker = L.marker([bin.latitude, bin.longitude], {
        binId: bin.id,
        icon: pin(number || "", bin.priority.toLowerCase() + (driver && !number ? " off-route" : ""), number ? 32 : 18),
        zIndexOffset: number ? 500 : 0,
      })
        .bindPopup(popup(`${bin.id}, ${tp(bin.location)}, ${bin.fillPercentage}%, ${tv(bin.priority)}`), { autoPan: bin.id !== openId })
        .addTo(layer.current);
      if (bin.id === openId) marker.openPopup();
    }

    // Zoom to fit only when bins are added or removed or another driver is chosen, not on every refresh.
    const key = (driver?.id ?? "") + bins.map((bin) => `${bin.id}:${bin.latitude},${bin.longitude}`).join("|");
    if (key !== fitted.current) {
      const points = driver ? [start, ...stops, end] : [start, ...drawable.map((bin) => [bin.latitude, bin.longitude])];
      map.current.fitBounds(points, { padding: [30, 30] });
      fitted.current = key;
    }

    onRouteReady({ stops: route.order.map((bin) => bin.id), distanceKm: route.distanceKm });
  }, [bins, depot, route, driver, onRouteReady]);

  return (
    <div className="route-map">
      <div className="route-map-tools">
        {driver ? <strong>{driver.name}</strong> : (
          <label>
            <input type="checkbox" checked={includeMedium} onChange={(e) => setIncludeMedium(e.target.checked)} />
            {text.include}
          </label>
        )}
        {me && (
          <button
            className="button"
            onClick={() => {
              map.current.setView([me.latitude, me.longitude], 15);
              meMarker.current?.openPopup();
            }}
          >
            {text.showMe}
          </button>
        )}
      </div>
      <div ref={box} className="route-map-canvas" dir="ltr" role="region" aria-label={t("routeMap")} />
      <ul className="map-legend">
        {driver && <li><span className="route-pin driver" aria-hidden="true">🚚</span> {t("truck")}</li>}
        <li><span className="route-pin depot" aria-hidden="true">D</span> {t("depot")}</li>
        <li><span className="route-pin high" aria-hidden="true">1</span> {t("stop")}</li>
        {me && <li><span className="route-pin me" aria-hidden="true" /> {text.here}</li>}
      </ul>
      <p className="muted">{text.note}{driver && ` ${ft("endsAtDepot")}`}</p>
      {route.skipped.length > 0 && (
        <p className="muted">{text.skipped} {route.skipped.map((bin) => bin.id).join(", ")}</p>
      )}
    </div>
  );
}
