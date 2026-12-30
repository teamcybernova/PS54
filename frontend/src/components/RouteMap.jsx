// Member 3: map and route. The route logic is in ../services/planRoute.js
import { useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import "./RouteMap.css";
import { planRoute } from "../services/planRoute.js";
import { PRIORITY_COLOURS } from "../services/format.js";
import { t, tv, tp } from "../i18n/index.js";

// Text the app's language files do not have. Other languages show English.
const TEXT = {
  en: {
    include: "Also collect Medium bins",
    note: "Suggested collection order. Lines and distance are straight-line, not by road, and include the return to the depot.",
    skipped: "Left out (bad coordinates):",
  },
  hi: {
    include: "मध्यम कूड़ेदान भी शामिल करें",
    note: "सुझाया गया संग्रहण क्रम। रेखाएँ और दूरी सीधी हैं, सड़क के अनुसार नहीं, और डिपो पर वापसी शामिल है।",
    skipped: "शामिल नहीं (गलत निर्देशांक):",
  },
  mr: {
    include: "मध्यम कचराकुंड्याही घ्या",
    note: "सुचवलेला संकलन क्रम. रेषा आणि अंतर सरळ आहेत, रस्त्यानुसार नाहीत, आणि डेपोवर परतणे धरले आहे.",
    skipped: "वगळले (चुकीचे निर्देशांक):",
  },
};

const pin = (label, colour, size) =>
  L.divIcon({
    className: "",
    html: `<span class="route-pin" style="width:${size}px;height:${size}px;background:${colour}">${label}</span>`,
    iconSize: [size, size],
  });

// Built as a text node, so a location name can never run as HTML.
const popup = (text) => Object.assign(document.createElement("span"), { textContent: text });

export default function RouteMap({ bins, depot, onRouteReady }) {
  const [includeMedium, setIncludeMedium] = useState(false);
  const box = useRef(null);
  const map = useRef(null);
  const layer = useRef(null);
  const fitted = useRef("");

  const route = useMemo(() => planRoute(depot, bins, includeMedium), [depot, bins, includeMedium]);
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
      fitted.current = "";
    };
  }, []);

  // Redraw markers and route whenever the data changes.
  useEffect(() => {
    // Remember the open pop-up, because redrawing removes it.
    let openId = null;
    layer.current.eachLayer((item) => { if (item.isPopupOpen()) openId = item.options.binId; });
    layer.current.clearLayers();
    const start = [depot.latitude, depot.longitude];
    const stops = route.order.map((bin) => [bin.latitude, bin.longitude]);
    const drawable = bins.filter((bin) => Number.isFinite(bin.latitude) && Number.isFinite(bin.longitude));

    if (stops.length) {
      L.polyline([start, ...stops, start], { color: "#1b6f86", weight: 4 }).addTo(layer.current);
    }
    L.marker(start, { icon: pin("D", "#123a46", 30) }).bindPopup(popup(t("depot"))).addTo(layer.current);

    for (const bin of drawable) {
      const number = route.order.findIndex((stop) => stop.id === bin.id) + 1;
      const marker = L.marker([bin.latitude, bin.longitude], {
        binId: bin.id,
        icon: pin(number || "", PRIORITY_COLOURS[bin.priority], number ? 28 : 16),
        zIndexOffset: number ? 500 : 0,
      })
        .bindPopup(popup(`${bin.id}, ${tp(bin.location)}, ${bin.fillPercentage}%, ${tv(bin.priority)}`), { autoPan: bin.id !== openId })
        .addTo(layer.current);
      if (bin.id === openId) marker.openPopup();
    }

    // Zoom to fit only when bins are added or removed, not on every refresh.
    const key = bins.map((bin) => `${bin.id}:${bin.latitude},${bin.longitude}`).join("|");
    if (key !== fitted.current) {
      const points = [start, ...drawable.map((bin) => [bin.latitude, bin.longitude])];
      map.current.fitBounds(points, { padding: [30, 30] });
      fitted.current = key;
    }

    onRouteReady({ stops: route.order.map((bin) => bin.id), distanceKm: route.distanceKm });
  }, [bins, depot, route, onRouteReady]);

  return (
    <div className="route-map">
      <label>
        <input type="checkbox" checked={includeMedium} onChange={(e) => setIncludeMedium(e.target.checked)} />
        {text.include}
      </label>
      <div ref={box} className="route-map-canvas" dir="ltr" />
      <p className="muted">{text.note}</p>
      {route.skipped.length > 0 && (
        <p className="muted">{text.skipped} {route.skipped.map((bin) => bin.id).join(", ")}</p>
      )}
    </div>
  );
}
