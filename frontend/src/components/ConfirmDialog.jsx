import { useState } from "react";
import Dialog from "./Dialog.jsx";
import { t } from "../i18n/index.js";

export default function ConfirmDialog({ title, text, action, onConfirm, onClose }) {
  const [busy, setBusy] = useState(false);

  async function confirm() {
    setBusy(true);
    await onConfirm();
    onClose();
  }

  return (
    <Dialog title={title} onClose={onClose}>
      <p>{text}</p>
      <div className="dialog-buttons">
        <button className="button" onClick={onClose}>{t("cancel")}</button>
        <button className="button danger" onClick={confirm} disabled={busy}>{action}</button>
      </div>
    </Dialog>
  );
}
