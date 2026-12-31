// Opens the driver's route in Google Maps, leg by leg. It only opens links: nothing here marks a stop
// as collected.
import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Map, RefreshCw } from "lucide-react";
import { useData } from "../services/DataContext.jsx";
import { DEPOT_ID, followPlan, legsOf, mapsLink } from "../services/mapsRoute.js";
import { t, tp } from "../i18n/index.js";

// Saved on the phone: it often closes this page while Google Maps is open.
const keyOf = (driverId) => `mapsPlan-${driverId}`;
function load(driverId) {
  try {
    const saved = JSON.parse(localStorage.getItem(keyOf(driverId)));
    if (Array.isArray(saved?.plan)) return saved;
  } catch { /* not readable: start again */ }
  return { plan: null, isNew: false };
}

// places: see placesOf. away and done: sets of dustbin IDs, see followPlan.
export default function MapsRoute({ driverId, places, away, done }) {
  const { setToast } = useData();
  const [saved, setSaved] = useState(() => load(driverId));
  const [chosen, setChosen] = useState({ route: "", leg: 0 });

  const { plan, isChanged } = followPlan(saved.plan, places, { away, done });
  const isNew = saved.isNew || isChanged; // until the driver opens the new route
  const now = JSON.stringify({ plan, isNew });
  useEffect(() => {
    localStorage.setItem(keyOf(driverId), now);
    setSaved((before) => (JSON.stringify(before) === now ? before : JSON.parse(now)));
    // Never take away the "Undo" button.
    if (isChanged) setToast((toast) => (toast?.action ? toast : { text: t("routeUpdated") }));
  }, [driverId, now, isChanged, setToast]);

  const legs = legsOf(plan, places);
  const open = legs.flatMap((leg, index) => (leg.length > 0 ? [index] : []));
  if (open.length === 0) return null;

  // The first leg that is not finished, or a later one that the driver chose for this route.
  const route = places.map((place) => place.id).join();
  const at = Math.max(0, chosen.route === route ? open.indexOf(chosen.leg) : 0);
  const choose = (step) => setChosen({ route, leg: open[at + step] });
  const leg = legs[open[at]];

  return (
    <section className="panel maps-route" aria-label="Google Maps">
      <div className="panel-header">
        <h3>{t("legOf", { n: open[at] + 1, x: legs.length })}</h3>
        <span className="muted">Google Maps</span>
      </div>
      {isNew && <p className="route-updated" role="status"><RefreshCw size={18} aria-hidden="true" /> {t("routeUpdated")}</p>}
      <ol>{leg.map((place, index) => <li key={index}>{place.id === DEPOT_ID ? t("depot") : <>{tp(place.location)} · {place.id}</>}</li>)}</ol>
      <a className="button" href={mapsLink(leg)} target="_blank" rel="noreferrer" onClick={() => setSaved({ plan, isNew: false })}>
        <Map size={18} aria-hidden="true" /> {t("openInMaps")}
      </a>
      {open.length > 1 && (
        <div className="leg-buttons">
          <button className="button" disabled={at === 0} onClick={() => choose(-1)}><ChevronLeft size={18} aria-hidden="true" /> {t("previousLeg")}</button>
          <button className="button" disabled={at === open.length - 1} onClick={() => choose(1)}>{t("nextLeg")} <ChevronRight size={18} aria-hidden="true" /></button>
        </div>
      )}
      <p className="muted">{t("mapsNote")}</p>
    </section>
  );
}
