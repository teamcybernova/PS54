import { X } from "lucide-react";
import { useData } from "../services/DataContext.jsx";
import { t } from "../i18n/index.js";

export default function Toast() {
  const { toast, setToast } = useData();
  return (
    <div role="status" className="toast-area">
      {toast && (
        <div className={toast.isError ? "toast error" : "toast"}>
          <span>{toast.text}</span>
          <button onClick={() => setToast(null)} aria-label={t("dismiss")}><X size={18} /></button>
        </div>
      )}
    </div>
  );
}
