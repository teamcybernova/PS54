// The checklist before a shift. Everything OK: the driver goes on duty at once. Otherwise the handler decides first.
import { useState } from "react";
import { Check, TriangleAlert } from "lucide-react";
import Dialog from "./Dialog.jsx";
import { t } from "../i18n/index.js";

export const PARTS = ["fuel", "tyres", "brakes", "lift"];

// mustWait: the handler decides in any case, because this truck was rejected before. onSend({ items, note }).
export default function ChecklistDialog({ mustWait, onSend, onClose }) {
  const [items, setItems] = useState({});
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const isComplete = PARTS.every((part) => part in items);
  const hasProblem = Object.values(items).includes(false);
  const waits = hasProblem || mustWait;

  async function send(event) {
    event.preventDefault();
    setBusy(true);
    await onSend({ items, ...(hasProblem && note.trim() && { note: note.trim() }) });
    onClose();
  }

  return (
    <Dialog title={t("checklist")} onClose={onClose}>
      <form onSubmit={send} className="checklist">
        <p>{t("checklistText")}</p>
        {PARTS.map((part) => (
          <fieldset key={part}>
            <legend>{t(`part_${part}`)}</legend>
            {[[true, "partOk", Check], [false, "partBad", TriangleAlert]].map(([value, label, Icon]) => (
              <label key={label} className={value ? "" : "bad"}>
                <input type="radio" name={part} required checked={items[part] === value} onChange={() => setItems({ ...items, [part]: value })} />
                <Icon size={18} aria-hidden="true" /> {t(label)}
              </label>
            ))}
          </fieldset>
        ))}
        {hasProblem && (
          <label className="field">
            {t("partNote")}
            <textarea rows={2} maxLength={200} value={note} onChange={(event) => setNote(event.target.value)} />
          </label>
        )}
        <p role="status" className="muted">{hasProblem && t("checklistFails")}</p>
        <div className="dialog-buttons">
          <button type="button" className="button" onClick={onClose}>{t("cancel")}</button>
          <button className="button primary" disabled={busy || !isComplete}>{t(waits ? "sendChecklist" : "goOnDuty")}</button>
        </div>
      </form>
    </Dialog>
  );
}
