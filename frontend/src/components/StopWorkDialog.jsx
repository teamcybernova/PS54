// "I can't continue": the driver says why, and the handler is told at once.
import { useState } from "react";
import Dialog from "./Dialog.jsx";
import { stopReason } from "../services/reasons.js";
import { t } from "../i18n/index.js";

const TYPES = ["breakdown", "accident", "health", "other"];

export default function StopWorkDialog({ onSend, onClose }) {
  const [type, setType] = useState("");
  const [busy, setBusy] = useState(false);

  async function send(event) {
    event.preventDefault();
    setBusy(true);
    await onSend(type);
    onClose();
  }

  return (
    <Dialog title={t("cantContinue")} onClose={onClose}>
      <form onSubmit={send}>
        <p>{t("cantContinueText")}</p>
        <fieldset className="choices">
          <legend className="hidden-label">{t("reason")}</legend>
          {TYPES.map((name) => (
            <label key={name}><input type="radio" name="type" value={name} required checked={type === name} onChange={() => setType(name)} /> {stopReason(name)}</label>
          ))}
        </fieldset>
        <div className="dialog-buttons">
          <button type="button" className="button" onClick={onClose}>{t("cancel")}</button>
          <button className="button danger" disabled={busy || !type}>{t("tellHandler")}</button>
        </div>
      </form>
    </Dialog>
  );
}
