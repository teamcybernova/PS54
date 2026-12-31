// Asks for the user's location as soon as the website opens, and shares it with every page.
// The browser shows the permission pop-up; a website cannot change its words or skip it.
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { saveLocation, deleteLocation } from "./api.js";
import { useAuth } from "./AuthContext.jsx";

const LocationContext = createContext(null);
export const useLocationSharing = () => useContext(LocationContext);

const ID_KEY = "deviceId"; // a random ID, so the backend can keep one location per browser
const SAVE_EVERY = 60_000; // milliseconds

export function LocationProvider({ children }) {
  // "asking", "shared", "denied", "unavailable" or "insecure"
  const [status, setStatus] = useState("asking");
  const [position, setPosition] = useState(null);
  const [blocked, setBlocked] = useState(false); // the browser will not ask again by itself
  const loggedIn = Boolean(useAuth().user);
  const watch = useRef(null);
  const latest = useRef(null);

  const share = useCallback(() => {
    if (!window.isSecureContext || !navigator.geolocation) return setStatus("insecure");
    navigator.geolocation.clearWatch(watch.current);
    setStatus("asking");
    watch.current = navigator.geolocation.watchPosition(
      ({ coords }) => {
        latest.current = { latitude: coords.latitude, longitude: coords.longitude, accuracy: coords.accuracy };
        setPosition(latest.current);
        setStatus("shared");
        setBlocked(false);
      },
      (error) => {
        if (error.code === error.PERMISSION_DENIED) {
          latest.current = null;
          setPosition(null);
          setStatus("denied");
          // Closing the pop-up also counts as denied, but then the browser can still ask again.
          const asked = navigator.permissions?.query({ name: "geolocation" }) ?? Promise.reject();
          asked.then(({ state }) => setBlocked(state === "denied")).catch(() => setBlocked(true));
          const id = localStorage.getItem(ID_KEY);
          if (id) deleteLocation(id).then(() => localStorage.removeItem(ID_KEY)).catch(() => {});
        } else if (!latest.current) {
          setStatus("unavailable"); // still watching, so it can recover by itself
        }
      },
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 10_000 }
    );
  }, []);

  useEffect(() => {
    share();
    // Notice when the user changes the permission in the browser settings.
    let permission;
    let closed = false;
    navigator.permissions?.query({ name: "geolocation" }).then((found) => {
      if (closed) return;
      permission = found;
      permission.onchange = () => { if (permission.state !== "prompt") share(); };
    }).catch(() => {});
    return () => {
      closed = true;
      if (permission) permission.onchange = null;
      navigator.geolocation?.clearWatch(watch.current);
    };
  }, [share]);

  // After login, save it in the backend at once, then every minute. A failed save is tried again next time.
  useEffect(() => {
    if (status !== "shared" || !loggedIn) return;
    const save = () => {
      let id = localStorage.getItem(ID_KEY);
      if (!id) localStorage.setItem(ID_KEY, (id = crypto.randomUUID()));
      saveLocation(id, latest.current).catch(() => {});
    };
    save();
    const timer = setInterval(save, SAVE_EVERY);
    return () => clearInterval(timer);
  }, [status, loggedIn]);

  return <LocationContext.Provider value={{ status, position, blocked, share }}>{children}</LocationContext.Provider>;
}
