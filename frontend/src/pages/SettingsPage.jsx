// Only for the handler: the time between sensor updates, extra waste for a demo, and resetting the fleet.
import { useState } from "react";
import { Link } from "react-router-dom";
import { Plus, QrCode, RotateCcw } from "lucide-react";
import ConfirmDialog from "../components/ConfirmDialog.jsx";
import LimitsForm from "../components/LimitsForm.jsx";
import SmsPanel, { TextSetting } from "../components/SmsPanel.jsx";
import * as api from "../services/api.js";
import { useData } from "../services/DataContext.jsx";
import { ft } from "../fleet/text.js";
import { t } from "../i18n/index.js";

export default function SettingsPage() {
  const { settings, run } = useData();
  const [minutes, setMinutes] = useState(String(settings.sensorMinutes));
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const isValid = /^\d+$/.test(minutes.trim()) && Number(minutes) >= 1 && Number(minutes) <= 60;

  async function change(event, action, text) {
    event.preventDefault();
    setBusy(true);
    await run(action, text);
    setBusy(false);
  }

  return (
    <>
      <header className="page-header"><h1>{t("settings")}</h1></header>
      <div className="settings">
        <section className="panel">
          <h2 id="sensor-title">{t("sensorInterval")}</h2>
          <form
            className="settings-form" noValidate
            onSubmit={(event) => change(event, () => api.saveSettings({ sensorMinutes: isValid ? Number(minutes) : null }), t("savedToast", { id: t("settings") }))}
          >
            <input
              type="number" inputMode="numeric" min={1} max={60} step={1} value={minutes}
              aria-labelledby="sensor-title" aria-invalid={!isValid} aria-describedby="sensor-note"
              onChange={(event) => setMinutes(event.target.value)}
            />
            <button className="button primary" disabled={busy}>{t("save")}</button>
            <p id="sensor-note" className={isValid ? "muted" : "field-error"}>{t("sensorNote")}</p>
          </form>
          <button className="button" disabled={busy} onClick={(event) => change(event, api.simulate, t("simulateDone"))}>
            <Plus size={18} aria-hidden="true" /> {t("simulateNow")}
          </button>
        </section>

        <LimitsForm title={t("checkRules")} note={t("checkRulesNote")} names={["verifiedMax", "partlyMax", "minDrop", "gpsMetres", "verifyMinutes"]} />

        <LimitsForm
          title={t("sensorRules")} note={t("sensorRulesNote")}
          names={["suspectJump", "suspectReadings", "fullMinutes", "cleanMinutes", "fastFactor", "fastMinutes", "fastMinRise"]}
        />

        <LimitsForm title={t("citizenReports")} note={t("reportRulesNote", { x: 20, y: 50 })} names={["reportMetres"]} />

        <LimitsForm title={t("planRules")} note={t("planRulesNote")} names={["topUpKm", "stopMinutes", "overdueMinutes"]} />

        <SmsPanel />

        <section className="panel">
          <h2>{t("qrCodes")}</h2>
          <TextSetting name="publicUrl" placeholder="https://waste.example.org" type="url" />
          <Link className="button" to="/qr-codes"><QrCode size={17} aria-hidden="true" /> {t("qrCodes")}</Link>
        </section>

        <section className="panel">
          <h2>{ft("reset")}</h2>
          <p className="muted">{ft("resetText")} {t("resetNote")}</p>
          <button className="button" onClick={() => setAsking(true)}><RotateCcw size={17} aria-hidden="true" /> {ft("reset")}</button>
        </section>
      </div>

      {asking && (
        <ConfirmDialog
          title={ft("resetAsk")} text={`${ft("resetText")} ${t("resetNote")}`} action={ft("reset")}
          onConfirm={() => run(api.resetFleet, ft("resetDone"))}
          onClose={() => setAsking(false)}
        />
      )}
    </>
  );
}
