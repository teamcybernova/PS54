// Three maps: where everybody is now (fleet/LiveMap.jsx), one route (components/RouteMap.jsx) and where
// dustbins fill fastest (components/HotspotMap.jsx).
import { useMemo, useState } from "react";
import HotspotMap from "../components/HotspotMap.jsx";
import RouteMap from "../components/RouteMap.jsx";
import { useData } from "../services/DataContext.jsx";
import { useLocationSharing } from "../services/LocationContext.jsx";
import DriverPicker from "../fleet/DriverPicker.jsx";
import LiveMap from "../fleet/LiveMap.jsx";
import { useFleet } from "../fleet/FleetContext.jsx";
import { pointOf, routeOf } from "../fleet/fleet.js";
import { t, tp } from "../i18n/index.js";

export default function MapPage() {
  const { settings: { depot } } = useData();
  const { selected } = useFleet();
  const [view, setView] = useState(selected ? "routeMap" : "liveMap"); // somebody who chose a driver wants to see the route
  return (
    <>
      <header className="page-header map-header">
        <h1>{t(view)}</h1>
        <div className="button-row">
          {["liveMap", "routeMap", "hotspots"].map((name) => (
            <button key={name} className="button" aria-pressed={view === name} onClick={() => setView(name)}>{t(name)}</button>
          ))}
        </div>
      </header>
      {view === "liveMap" && <LiveMap depot={depot} />}
      {view === "routeMap" && <RouteView />}
      {view === "hotspots" && <HotspotMap depot={depot} />}
    </>
  );
}

function RouteView() {
  const { bins, settings } = useData();
  const { position } = useLocationSharing();
  const [route, setRoute] = useState(null); // filled in by RouteMap
  const { depot } = settings;
  const { fleet, selected } = useFleet();

  // The chosen driver's own route, or null for the suggested route through every full dustbin.
  const driver = useMemo(() => {
    if (!selected) return null;
    const stops = routeOf(fleet, selected.id).stops.map((id) => bins.find((bin) => bin.id === id)).filter(Boolean);
    return { id: selected.id, name: selected.name, ...pointOf(selected), stops };
  }, [selected, fleet, bins]);
  const toCollect = driver?.stops ?? bins.filter((bin) => bin.status === "Collection Required");
  const start = driver ?? depot;

  return (
    <>
      <DriverPicker />
      <div className="map-layout">
        <RouteMap bins={bins} depot={depot} me={position} driver={driver} onRouteReady={setRoute} />
        <aside className="panel">
          <h2>{t("routeInfo")}</h2>
          {route ? (
            <>
              <p>{t("km", { x: route.distanceKm })}{route.minutes !== null && `, ${t("minutes", { x: route.minutes })}`}, {t("stops", { x: route.stops.length })}</p>
              <ol className="stops">{route.stops.map((id) => <li key={id}>{id}</li>)}</ol>
            </>
          ) : (
            <p className="muted">{t("noRoute")}</p>
          )}
          <h2>{t("startPoint")}</h2>
          <p>{driver ? driver.name : t("depot")}<br /><span className="muted">{start.latitude}, {start.longitude}</span></p>
          <h2>{t("toVisit")} ({toCollect.length})</h2>
          {toCollect.length === 0 && <p className="muted">{t("noneWaiting")}</p>}
          <ul className="visit-list">
            {toCollect.map((bin) => (
              <li key={bin.id}><strong>{bin.id}</strong> {tp(bin.location)}<span className="number">{bin.fillPercentage}%</span></li>
            ))}
          </ul>
        </aside>
      </div>
    </>
  );
}
