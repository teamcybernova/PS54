// What the maps (RouteMap.jsx, LiveMap.jsx and HotspotMap.jsx) need from Leaflet. They move without an
// animation (animate: false): one that still runs when the page changes throws an error.
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import "../components/RouteMap.css";

// kind is "depot", "me", "driver" or a priority in small letters. RouteMap.css has the colours.
export const pin = (label, kind, size) =>
  L.divIcon({
    className: "",
    html: `<span class="route-pin ${kind}" style="width:${size}px;height:${size}px">${label}</span>`,
    iconSize: [size, size],
  });

// Built as a text node, so a location name can never run as HTML.
export const popup = (text) => Object.assign(document.createElement("span"), { textContent: text });

export function createMap(box, { latitude, longitude }) {
  const map = L.map(box).setView([latitude, longitude], 13);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  }).addTo(map);
  return map;
}
