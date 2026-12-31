// Only for the handler: the time between sensor updates, and extra waste for a demo.
import { useState } from "react";
import { Plus } from "lucide-react";
import * as api from "../services/api.js";
import { useData } from "../services/DataContext.jsx";
import { t } from "../i18n/index.js";

export default function SettingsPage() {
  const { settings, run } = useData();
  const [minutes, setMinutes] = useState(String(settings.sensorMinutes));
  const [busy, setBusy] = useState(false);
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
      <form
        className="panel settings-form" noValidate
        onSubmit={(event) => change(event, () => api.saveSettings({ sensorMinutes: isValid ? Number(minutes) : null }), t("savedToast", { id: t("settings") }))}
      >
        <label className="field">
          {t("sensorInterval")}
          <input
            type="number" inputMode="numeric" min={1} max={60} step={1} value={minutes} aria-invalid={!isValid} aria-describedby="sensor-note"
            onChange={(event) => setMinutes(event.target.value)}
          />
        </label>
        <p id="sensor-note" className={isValid ? "muted" : "field-error"}>{t("sensorNote")}</p>
        <button className="button primary" disabled={busy}>{t("save")}</button>
      </form>
      <section className="panel">
        <button className="button" disabled={busy} onClick={(event) => change(event, api.simulate, t("simulateDone"))}>
          <Plus size={18} aria-hidden="true" /> {t("simulateNow")}
        </button>
      </section>
    </>
  );
}
