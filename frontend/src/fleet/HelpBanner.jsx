// On top of every page of the handler: drivers who cannot continue. Shown within a few seconds.
import { useEffect, useState } from "react";
import { Check, Siren, UserRoundX } from "lucide-react";
import * as api from "../services/api.js";
import { useData } from "../services/DataContext.jsx";
import { formatTime } from "../services/format.js";
import { stopReason } from "../services/reasons.js";
import { t } from "../i18n/index.js";
import CallDriver from "./CallDriver.jsx";
import { useFleet } from "./FleetContext.jsx";
import { routeOf } from "./fleet.js";
import HandoverDialog from "./HandoverDialog.jsx";

const ASK_EVERY = 3000; // milliseconds. The other data is loaded less often.

export default function HelpBanner() {
  const { reviews, run, refresh } = useData();
  const { fleet } = useFleet();
  const [handover, setHandover] = useState(null); // { driverId, reason } while the window is open
  const alerts = reviews.alerts.filter((alert) => alert.kind === "cantContinue");
  const newest = Math.max(0, ...alerts.map((alert) => alert.number));

  useEffect(() => {
    const timer = setInterval(async () => {
      const { number } = await api.getUrgentAlert().catch(() => ({ number: newest }));
      if (number !== newest) refresh();
    }, ASK_EVERY);
    return () => clearInterval(timer);
  }, [newest, refresh]);

  return (
    <>
      <div role="alert" className="help-banners">
        {alerts.map(({ number, driverId, driverName, details, createdAt }) => {
          const driver = fleet.drivers.find((item) => item.id === driverId);
          const why = stopReason(details.type);
          return (
            <div key={number} className="banner">
              <p><Siren size={20} aria-hidden="true" /> <span>{t("alert_cantContinue", { name: driverName })} {why} · {formatTime(createdAt)}</span></p>
              <div className="button-row">
                {routeOf(fleet, driverId).stops.length > 0 && (
                  <button className="button primary" onClick={() => setHandover({ driverId, reason: why })}><UserRoundX size={17} aria-hidden="true" /> {t("handOver")}</button>
                )}
                {driver && <CallDriver driver={driver} />}
                <button className="button" onClick={() => run(() => api.markAlertSeen(number), t("seen"))}><Check size={17} aria-hidden="true" /> {t("seen")}</button>
              </div>
            </div>
          );
        })}
      </div>
      {handover && <HandoverDialog driverId={handover.driverId} startReason={handover.reason} onClose={() => setHandover(null)} />}
    </>
  );
}
