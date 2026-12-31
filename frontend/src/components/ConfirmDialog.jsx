import { useState } from "react";
import Dialog from "./Dialog.jsx";
import { t } from "../i18n/index.js";

// text says what will be lost. detail is optional, for example the dustbins that are affected.
export default function ConfirmDialog({ title, text, detail, action, onConfirm, onClose }) {
  const [busy, setBusy] = useState(false);

  async function confirm() {
    setBusy(true);
    await onConfirm();
    onClose();
  }

  return (
    <Dialog title={title} onClose={onClose}>
      <p>{text}</p>
      {detail && <p className="dialog-detail">{detail}</p>}
      <div className="dialog-buttons">
        <button className="button" onClick={onClose}>{t("cancel")}</button>
        <button className="button danger" onClick={confirm} disabled={busy}>{action}</button>
      </div>
    </Dialog>
  );
}
