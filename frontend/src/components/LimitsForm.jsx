// A group of numbers on the Settings page. The backend sends the values and what is allowed.
import { useState } from "react";
import * as api from "../services/api.js";
import { useData } from "../services/DataContext.jsx";
import { t } from "../i18n/index.js";

export default function LimitsForm({ title, note, names }) {
  const { settings: { limits, ranges }, run } = useData();
  const [form, setForm] = useState(() => Object.fromEntries(names.map((name) => [name, String(limits[name])])));
  const [busy, setBusy] = useState(false);

  const isValid = (name) => {
    const { min, max, whole } = ranges[name];
    const value = Number(form[name]);
    return form[name].trim() !== "" && value >= min && value <= max && (!whole || Number.isInteger(value));
  };

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    await run(() => api.saveSettings(Object.fromEntries(names.map((name) => [name, isValid(name) ? Number(form[name]) : null]))), t("savedToast", { id: title }));
    setBusy(false);
  }

  return (
    <section className="panel">
      <h2>{title}</h2>
      {note && <p className="muted">{note}</p>}
      <form onSubmit={save} noValidate>
        {names.map((name) => (
          <label key={name} className="field limit-field">
            {t(name)}
            <input
              type="number" step={ranges[name].whole ? 1 : "any"} min={ranges[name].min} max={ranges[name].max} value={form[name]}
              aria-invalid={!isValid(name)} onChange={(event) => setForm({ ...form, [name]: event.target.value })}
            />
            {!isValid(name) && <span className="field-error"><span dir="ltr">{ranges[name].min} – {ranges[name].max}</span></span>}
          </label>
        ))}
        <button className="button primary" disabled={busy}>{t("save")}</button>
      </form>
    </section>
  );
}
