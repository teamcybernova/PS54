// The road line, km and minutes of a route. Until the answer is there, or if it fails, the map uses straight lines.
import { useEffect, useRef, useState } from "react";
import { getRoad } from "./api.js";
import { distanceKm } from "./collectionOrder.js";

const MOVED_KM = 0.2; // a driver who moved less than this keeps the same line
const ASK_AGAIN_MS = 90_000; // after a failure
const MAX_POINTS = 60; // the backend refuses more

// points: in visit order. Returns null while waiting, else { isRoad, km, minutes, line }.
export function useRoad(points) {
  const start = useRef(null);
  if (points.length && (!start.current || distanceKm(start.current, points[0]) > MOVED_KM)) start.current = points[0];
  const path = [start.current, ...points.slice(1)].map((point) => point && { latitude: point.latitude, longitude: point.longitude });
  const key = points.length > 1 && points.length <= MAX_POINTS ? JSON.stringify(path) : "";

  const [answer, setAnswer] = useState({ key: "", road: null });
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (!key) return;
    let isCurrent = true;
    let timer;
    getRoad(JSON.parse(key))
      .catch(() => ({ isRoad: false })) // no connection
      .then((road) => {
        if (!isCurrent) return;
        setAnswer({ key, road });
        if (!road.isRoad) timer = setTimeout(() => setTries((n) => n + 1), ASK_AGAIN_MS);
      });
    return () => { isCurrent = false; clearTimeout(timer); };
  }, [key, tries]);
  if (points.length > MAX_POINTS) return { isRoad: false };
  return key && answer.key === key ? answer.road : null;
}
