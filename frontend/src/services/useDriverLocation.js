// Where the driver is: "depot", "gps" or the ID of a dustbin.
// Until the user picks one, a shared location is used, otherwise the depot.
import { useEffect, useState } from "react";
import { useData } from "./DataContext.jsx";
import { useLocationSharing } from "./LocationContext.jsx";
import { t } from "../i18n/index.js";

const KEY = "driver";

export function useDriverLocation() {
  const { bins, settings, setToast } = useData();
  const { status, position: gps, share } = useLocationSharing();
  const [saved, setSaved] = useState(() => localStorage.getItem(KEY));

  const choose = (value) => {
    localStorage.setItem(KEY, value);
    setSaved(value);
    if (value === "gps" && !gps) share(); // asks again
  };

  // GPS was picked but is not available: say so and go back to the depot.
  const failed = saved === "gps" && !gps && status !== "asking";
  useEffect(() => {
    if (!failed) return;
    localStorage.removeItem(KEY);
    setSaved(null);
    setToast({ text: t("gpsFailed"), isError: true });
  }, [failed, setToast]);

  const bin = bins.find((item) => item.id === saved);
  const locating = saved === "gps" && !gps && status === "asking";
  const useGps = locating || (gps && saved !== "depot" && !bin);
  const choice = bin ? bin.id : useGps ? "gps" : "depot";
  const position = bin ?? (useGps && gps ? gps : settings.depot);
  return { choice, choose, position, locating };
}
