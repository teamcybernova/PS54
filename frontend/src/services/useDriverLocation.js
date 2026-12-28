// Remembers where the driver is: "depot", "gps" or the ID of a dustbin.
import { useEffect, useState } from "react";
import { useData } from "./DataContext.jsx";
import { t } from "../i18n/index.js";

const KEY = "driverLocation";

export function useDriverLocation() {
  const { bins, settings, setToast } = useData();
  const [saved, setSaved] = useState(() => localStorage.getItem(KEY) ?? "depot");
  const [gps, setGps] = useState(null);

  const choose = (value) => {
    localStorage.setItem(KEY, value);
    setSaved(value);
  };

  // Follow the device while GPS is chosen, so the order changes as the truck moves.
  useEffect(() => {
    if (saved !== "gps") return;
    const fail = () => {
      setGps(null);
      choose("depot");
      setToast({ text: t("gpsFailed"), isError: true });
    };
    if (!navigator.geolocation) return fail();
    const watch = navigator.geolocation.watchPosition(
      ({ coords }) => setGps({ latitude: coords.latitude, longitude: coords.longitude }),
      fail,
      { enableHighAccuracy: true, timeout: 15_000 }
    );
    return () => navigator.geolocation.clearWatch(watch);
  }, [saved, setToast]);

  const bin = bins.find((item) => item.id === saved);
  const choice = saved === "gps" || bin ? saved : "depot"; // the chosen bin may have been deleted
  const position = (choice === "gps" ? gps : bin) ?? settings.depot;
  return { choice, choose, position, locating: choice === "gps" && !gps };
}
