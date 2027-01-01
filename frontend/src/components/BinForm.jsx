import { useState } from "react";
import Dialog from "./Dialog.jsx";
import { addBin, editBin } from "../services/api.js";
import { useData } from "../services/DataContext.jsx";
import { t, tv } from "../i18n/index.js";

const empty = { id: "", location: "", latitude: "", longitude: "", fillPercentage: "0", status: "", sizeL: "240", wasteType: "dry" };
const TYPES = ["wet", "dry", "hazardous"];

// One form for both jobs: adding (no bin given) and editing (bin given).
export default function BinForm({ bin, onClose }) {
  const { settings, refresh, setToast } = useData();
  const [form, setForm] = useState(
    bin ? Object.fromEntries(Object.keys(empty).map((key) => [key, String(bin[key])])) : empty
  );
  const [errors, setErrors] = useState({});
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);

  const change = (event) => setForm({ ...form, [event.target.name]: event.target.value });

  async function save(event) {
    event.preventDefault();
    setSaving(true);
    setErrors({});
    setMessage("");

    // An empty box is sent as null so the backend can explain what is missing.
    const toNumber = (text) => (text.trim() === "" ? null : Number(text));
    const data = {
      location: form.location,
      latitude: toNumber(form.latitude),
      longitude: toNumber(form.longitude),
      sizeL: toNumber(form.sizeL),
      wasteType: form.wasteType,
    };
    // Only a new bin gets a starting level. After that the sensor owns it, so an
    // edit must not overwrite a newer reading.
    if (!bin) data.fillPercentage = toNumber(form.fillPercentage);
    if (!bin && form.id.trim()) data.id = form.id.trim();
    // Send the status only if it was changed. Otherwise the backend decides it.
    if (form.status && form.status !== bin?.status) data.status = form.status;

    try {
      const saved = bin ? await editBin(bin.id, data) : await addBin(data);
      await refresh();
      setToast({ text: t("savedToast", { id: saved.id }) });
      onClose();
    } catch (problem) {
      setErrors(problem.fields ?? {});
      setMessage(problem.fields ? "" : ["loadLimit", "typeInUse"].includes(problem.code) ? problem.message : t("checkValue"));
      setSaving(false);
    }
  }

  // A plain function (not a component) so typing never loses focus.
  const field = (name, label, props) => (
    <label className="field">
      {label}
      <input
        name={name} value={form[name]} onChange={change}
        aria-invalid={Boolean(errors[name])} {...props}
      />
      {errors[name] && <span className="field-error">{t("checkValue")}</span>}
    </label>
  );
  const number = { type: "number", step: "any" };

  return (
    <Dialog title={bin ? t("editBin", { id: bin.id }) : t("addBin")} onClose={onClose}>
      <form onSubmit={save} noValidate>
        {!bin && field("id", t("idField"), { placeholder: "B016" })}
        {field("location", t("location"))}
        <div className="field-pair">
          {field("latitude", t("latitude"), { ...number, placeholder: "18.9767" })}
          {field("longitude", t("longitude"), { ...number, placeholder: "72.8331" })}
        </div>
        <div className="field-pair">
          {field("sizeL", t("binSize"), { ...number, min: 10, max: 20000 })}
          <label className="field">
            {t("wasteType")}
            <select name="wasteType" value={form.wasteType} onChange={change}>{TYPES.map((type) => <option key={type} value={type}>{t(`waste_${type}`)}</option>)}</select>
          </label>
        </div>
        <div className="field-pair">
          {!bin && field("fillPercentage", t("startFill"), { ...number, min: 0, max: 100 })}
          <label className="field">
            {t("collectionStatus")}
            <select name="status" value={form.status} onChange={change} disabled={["Verifying", "Partly collected"].includes(bin?.status)}>
              {!bin && <option value="">{t("setAuto")}</option>}
              {/* The handler cannot choose this one, but the dustbin has it. */}
              {bin && !settings.statuses.includes(bin.status) && <option value={bin.status}>{tv(bin.status)}</option>}
              {settings.statuses.map((status) => <option key={status} value={status}>{tv(status)}</option>)}
            </select>
            {errors.status && <span className="field-error">{t("checkValue")}</span>}
          </label>
        </div>
        <p className="muted">{t("formNote")}</p>
        {message && <p className="field-error" role="alert">{message}</p>}
        <div className="dialog-buttons">
          <button type="button" className="button" onClick={onClose}>{t("cancel")}</button>
          <button className="button primary" disabled={saving}>{bin ? t("save") : t("addBin")}</button>
        </div>
      </form>
    </Dialog>
  );
}
