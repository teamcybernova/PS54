// The driver says why they stop: before going off duty, or with "I can't continue".
import { useState } from "react";
import Dialog from "./Dialog.jsx";
import { stopReason } from "../services/reasons.js";
import { t } from "../i18n/index.js";

const MIN_NOTE = 3;

// types: the reasons to choose from. "other" needs a note. onSend({ type, note }).
export default function StopWorkDialog({ title, text, types, action, onSend, onClose }) {
  const [type, setType] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const needsNote = type === "other";

  async function send(event) {
    event.preventDefault();
    setBusy(true);
    await onSend({ type, ...(needsNote && { note: note.trim() }) });
    onClose();
  }

  return (
    <Dialog title={title} onClose={onClose}>
      <form onSubmit={send}>
        {text && <p>{text}</p>}
        <fieldset className="choices">
          <legend className="hidden-label">{t("reason")}</legend>
          {types.map((name) => (
            <label key={name}><input type="radio" name="type" value={name} required checked={type === name} onChange={() => setType(name)} /> {stopReason(name)}</label>
          ))}
        </fieldset>
        {needsNote && (
          <label className="field">
            {t("offDutyNote")}
            <textarea rows={2} minLength={MIN_NOTE} maxLength={200} required autoFocus value={note} onChange={(event) => setNote(event.target.value)} />
          </label>
        )}
        <div className="dialog-buttons">
          <button type="button" className="button" onClick={onClose}>{t("cancel")}</button>
          <button className="button danger" disabled={busy || !type || (needsNote && note.trim().length < MIN_NOTE)}>{action}</button>
        </div>
      </form>
    </Dialog>
  );
}
