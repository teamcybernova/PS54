// ============================================================
//  MEMBER 3: PUT YOUR MAP AND ROUTE IN THIS FILE.
//
//  You receive:
//    bins   all dustbins, always up to date. Each one has:
//           id, location, latitude, longitude, fillPercentage,
//           priority, status, lastUpdated
//    depot  { name, latitude, longitude }
//
//  Call onRouteReady({ stops: ["B005", "B003"], distanceKm: 8.4 })
//  after you work out a route. The panel beside the map shows it.
//  Call it inside useEffect or a click handler, not while rendering.
//
//  Full guide: docs/MEMBER3_GUIDE.md
// ============================================================
import { MapPinned } from "lucide-react";
import { t } from "../i18n/index.js";

export default function RouteMap({ bins, depot, onRouteReady }) {
  // Delete everything inside this return and show your map instead.
  return (
    <div className="map-placeholder">
      <MapPinned size={40} aria-hidden="true" />
      <h2>{t("mapMissing")}</h2>
      <p>{t("mapText")}</p>
    </div>
  );
}
