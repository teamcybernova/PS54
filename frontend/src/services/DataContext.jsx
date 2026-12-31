// Loads the backend data once and shares it with every page.
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";

const DataContext = createContext(null);
export const useData = () => useContext(DataContext);

// Catches changes made elsewhere and notices if the backend stops.
const REFRESH_EVERY = 10_000; // milliseconds

// load comes from api.js: loadForHandler or loadForDriver.
export function DataProvider({ load, children }) {
  const [data, setData] = useState(null); // what load returned
  const [error, setError] = useState("");
  const [toast, setToast] = useState(null); // { text, isError }
  const latest = useRef(0);

  const refresh = useCallback(async () => {
    const number = ++latest.current;
    try {
      const { msToNextUpdate, ...next } = await load();
      if (number !== latest.current) return; // a newer refresh has started
      const nextUpdateAt = msToNextUpdate == null ? null : Date.now() + msToNextUpdate;
      setData({ ...next, nextUpdateAt });
      setError("");
    } catch (problem) {
      if (number === latest.current) setError(problem.message);
    }
  }, [load]);

  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, REFRESH_EVERY);
    return () => clearInterval(timer);
  }, [refresh]);

  // Reload the moment new sensor readings arrive, so there is no delay.
  useEffect(() => {
    if (!data?.nextUpdateAt) return;
    const timer = setTimeout(refresh, data.nextUpdateAt - Date.now() + 250);
    return () => clearTimeout(timer);
  }, [data?.nextUpdateAt, refresh]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(timer);
  }, [toast]);

  // Runs a change, reloads the data, then shows a message.
  // Returns true if it worked.
  const run = useCallback(async (action, successText) => {
    try {
      const result = await action();
      await refresh();
      setToast({ text: typeof successText === "function" ? successText(result) : successText });
      return true;
    } catch (problem) {
      setToast({ text: problem.message, isError: true });
      return false;
    }
  }, [refresh]);

  return (
    <DataContext.Provider value={{ ...data, ready: data !== null, error, refresh, run, toast, setToast }}>
      {children}
    </DataContext.Provider>
  );
}
