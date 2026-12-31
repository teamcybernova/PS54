// The handler approves or rejects a stop in review, and says why.
import { useState } from "react";
import Dialog from "./Dialog.jsx";
import { t } from "../i18n/index.js";

const MIN = 3;

export default function DecisionDialog({ binId, approve, onDecide, onClose }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const action = t(approve ? "approve" : "reject");

  async function send(event) {
    event.preventDefault();
    setBusy(true);
    await onDecide(reason.trim());
    onClose();
  }

  return (
    <Dialog title={`${action}: ${binId}`} onClose={onClose}>
      <form onSubmit={send}>
        <label className="field">
          {t("reason")}
          <textarea rows={3} maxLength={200} required autoFocus value={reason} onChange={(event) => setReason(event.target.value)} />
        </label>
        <p className="muted">{t("reasonNote")}</p>
        <div className="dialog-buttons">
          <button type="button" className="button" onClick={onClose}>{t("cancel")}</button>
          <button className={approve ? "button primary" : "button danger"} disabled={busy || reason.trim().length < MIN}>{action}</button>
        </div>
      </form>
    </Dialog>
  );
}
