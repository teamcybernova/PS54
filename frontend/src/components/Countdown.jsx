import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { useData } from "../services/DataContext.jsx";
import { t } from "../i18n/index.js";

// Shows how long is left until the next sensor readings.
export default function Countdown() {
  const { nextUpdateAt } = useData();
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  if (!nextUpdateAt) return null;
  const seconds = Math.max(0, Math.ceil((nextUpdateAt - now) / 1000));
  const time = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

  return (
    <p className="countdown">
      <RefreshCw size={16} aria-hidden="true" /> {t("nextRefresh")} <strong dir="ltr">{time}</strong>
    </p>
  );
}
