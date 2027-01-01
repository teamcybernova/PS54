// Where dustbins fill fastest: a heatmap, the top 5 and what would help there.
import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import { Flame } from "lucide-react";
import { Empty, Loading } from "./States.jsx";
import * as api from "../services/api.js";
import { useData } from "../services/DataContext.jsx";
import { createMap, pin, popup } from "../services/mapTools.js";
import { t, tp } from "../i18n/index.js";

const PERIODS = [7, 30];
const TOP = 5;
const SPOT = 120; // pixels
const WHY = { extra: ["suggestExtra", "whyExtra"], bigger: ["suggestBigger", "whyBigger"], keep: ["suggestKeep", "whyKeep"] };

// From marigold (slower) to coral (faster), compared with the fastest area.
const heatOf = (share) => `color-mix(in oklab, var(--coral) ${Math.round(share * 100)}%, var(--marigold))`;
const spot = (share) => L.divIcon({
  className: "", iconSize: [SPOT, SPOT],
  html: `<span class="heat-spot" style="--heat:${heatOf(share)};opacity:${(0.45 + share * 0.45).toFixed(2)}"></span>`,
});

function Area({ area, rank }) {
  const [what, why] = WHY[area.suggestion];
  return (
    <li>
      <p className="live-name"><span className="route-pin high" aria-hidden="true">{rank}</span> <strong>{tp(area.location)}</strong> <span className="number">{t("fillRate", { x: area.perHour })}</span></p>
      <p><strong>{t(what)}</strong></p>
      <p className="cell-note">{area.hoursToFull === null ? "" : t(why, { x: area.hoursToFull })} {area.overflows > 0 && `${t("overflows")}: ${area.overflows}.`}</p>
      <p className="cell-note">{area.binIds.join(", ")} · {t("hotNote", { n: area.hours })}</p>
    </li>
  );
}

export default function HotspotMap({ depot }) {
  const { nextUpdateAt } = useData();
  const [days, setDays] = useState(7);
  const [found, setFound] = useState(null);
  const [error, setError] = useState("");
  const box = useRef(null);
  const map = useRef(null);
  const layer = useRef(null);
  const isFitted = useRef(false);

  useEffect(() => {
    let isCurrent = true;
    api.getHotspots(days).then(
      (answer) => { if (isCurrent) { setFound(answer); setError(""); } },
      (problem) => { if (isCurrent) setError(problem.message); }
    );
    return () => { isCurrent = false; };
  }, [days, nextUpdateAt]);

  useEffect(() => {
    map.current = createMap(box.current, depot);
    layer.current = L.layerGroup().addTo(map.current);
    return () => { map.current.remove(); isFitted.current = false; };
  }, []);

  const areas = found?.areas ?? [];
  const known = areas.filter((area) => area.perHour !== null);
  const fastest = known[0]?.perHour ?? 0;

  useEffect(() => {
    layer.current.clearLayers();
    for (const area of areas) {
      const place = [area.latitude, area.longitude];
      const rank = known.indexOf(area) + 1;
      const text = `${tp(area.location)} (${area.binIds.join(", ")}): ${rank ? t("fillRate", { x: area.perHour }) : t("notEnoughData")}`;
      if (rank && fastest > 0) L.marker(place, { icon: spot(area.perHour / fastest), interactive: false, keyboard: false, zIndexOffset: -10000 }).addTo(layer.current);
      const isTop = rank > 0 && rank <= TOP;
      L.marker(place, { icon: isTop ? pin(rank, "high", 30) : pin(rank ? "" : "?", rank ? "spot" : "no-data", rank ? 14 : 24), title: text, alt: text, zIndexOffset: isTop ? 1000 - rank : 0 }).bindPopup(popup(text)).addTo(layer.current);
    }
    if (areas.length > 0 && !isFitted.current) {
      map.current.fitBounds(areas.map((area) => [area.latitude, area.longitude]), { padding: [60, 60], maxZoom: 15, animate: false });
      isFitted.current = true;
    }
  }, [found]);

  return (
    <>
      <div className="button-row" role="group" aria-label={t("period")}>
        {PERIODS.map((n) => <button key={n} className="button" aria-pressed={days === n} onClick={() => setDays(n)}>{t("lastDays", { n })}</button>)}
      </div>
      {error && <p className="field-error" role="alert">{error}</p>}
      {found?.isSimulated && <p className="notice"><strong>{t("simulatedData")}.</strong> {t("hotSimulated")}</p>}
      {known.length > 0 && found.daysWithReadings < days && <p className="muted">{t("hotPart", { n: found.daysWithReadings, x: days })}</p>}
      <div className="map-layout">
        <div className="route-map">
          <div ref={box} className="route-map-canvas" dir="ltr" role="region" aria-label={t("hotspots")} />
          <ul className="map-legend">
            {known.length > 0 && <li className="heat-legend">{t("slower")} ({t("fillRate", { x: known.at(-1).perHour })}) <i aria-hidden="true" /> {t("faster")} ({t("fillRate", { x: fastest })})</li>}
            <li><span className="route-pin no-data" aria-hidden="true">?</span> {t("notEnoughData")}</li>
          </ul>
        </div>
        <aside className="panel live-list">
          <h2>{t("topAreas")}</h2>
          {!found && !error && <Loading />}
          {found && known.length === 0 && <Empty Icon={Flame} text={t("notEnoughData")} />}
          <ol>{known.slice(0, TOP).map((area, index) => <Area key={area.location} area={area} rank={index + 1} />)}</ol>
        </aside>
      </div>
    </>
  );
}
