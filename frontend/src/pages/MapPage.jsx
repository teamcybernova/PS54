// Page layout around the map. Member 3 only needs to edit
// components/RouteMap.jsx, not this file.
import { useState } from "react";
import RouteMap from "../components/RouteMap.jsx";
import { useData } from "../services/DataContext.jsx";
import { t, tp } from "../i18n/index.js";

export default function MapPage() {
  const { bins, settings } = useData();
  const [route, setRoute] = useState(null); // filled in by Member 3's code
  const { depot } = settings;
  const toCollect = bins.filter((bin) => bin.status === "Collection Required");

  return (
    <>
      <header className="page-header"><h1>{t("routeMap")}</h1></header>
      <div className="map-layout">
        <RouteMap bins={bins} depot={depot} onRouteReady={setRoute} />
        <aside className="panel">
          <h2>{t("routeInfo")}</h2>
          {route ? (
            <>
              <p>{t("km", { x: route.distanceKm })}, {t("stops", { x: route.stops.length })}</p>
              <ol className="stops">{route.stops.map((id) => <li key={id}>{id}</li>)}</ol>
            </>
          ) : (
            <p className="muted">{t("noRoute")}</p>
          )}
          <h2>{t("startPoint")}</h2>
          <p>{t("depot")}<br /><span className="muted">{depot.latitude}, {depot.longitude}</span></p>
          <h2>{t("toVisit")} ({toCollect.length})</h2>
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
