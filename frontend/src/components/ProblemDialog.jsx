// The driver says why a stop cannot be collected.
import { useState } from "react";
import Dialog from "./Dialog.jsx";
import PhotoInput from "./PhotoInput.jsx";
import { t } from "../i18n/index.js";

const TYPES = ["blocked", "damaged", "truckFull", "breakdown"];

export default function ProblemDialog({ bin, onSend, onClose }) {
  const [type, setType] = useState("");
  const [photo, setPhoto] = useState(null);
  const [busy, setBusy] = useState(false);

  async function send(event) {
    event.preventDefault();
    setBusy(true);
    await onSend({ type, ...(photo && { photo }) });
    onClose();
  }

  return (
    <Dialog title={`${t("cantCollect")}: ${bin.id}`} onClose={onClose}>
      <form onSubmit={send}>
        <fieldset className="choices">
          <legend className="hidden-label">{t("cantCollect")}</legend>
          {TYPES.map((name) => (
            <label key={name}><input type="radio" name="type" value={name} required checked={type === name} onChange={() => setType(name)} /> {t(`problem_${name}`)}</label>
          ))}
        </fieldset>
        <PhotoInput onChange={setPhoto} />
        <p className="muted">{t("problemNote")}</p>
        <div className="dialog-buttons">
          <button type="button" className="button" onClick={onClose}>{t("cancel")}</button>
          <button className="button primary" disabled={busy || !type}>{t("sendReport")}</button>
        </div>
      </form>
    </Dialog>
  );
}
