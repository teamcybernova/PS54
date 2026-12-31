import { useEffect, useRef } from "react";
import { CircleAlert, CircleCheck, X } from "lucide-react";
import { useData } from "../services/DataContext.jsx";
import { t } from "../i18n/index.js";

const SECONDS = 5;

// toast: { text, isError, seconds, action: { label, onClick } }. An error stays until it is closed.
export default function Toast() {
  const { toast, setToast } = useData();
  const box = useRef(null);

  useEffect(() => {
    if (!toast || toast.isError) return;
    const close = () => setToast((now) => (now === toast ? null : now));
    const timer = setTimeout(() => {
      // Never take away a button that somebody has reached with the keyboard.
      if (box.current?.contains(document.activeElement)) box.current.addEventListener("focusout", close, { once: true });
      else close();
    }, (toast.seconds ?? SECONDS) * 1000);
    return () => clearTimeout(timer);
  }, [toast, setToast]);

  const Icon = toast?.isError ? CircleAlert : CircleCheck;
  return (
    <div role="status" className="toast-area" ref={box}>
      {toast && (
        <div key={toast.text} className={toast.isError ? "toast error" : "toast"}>
          <Icon size={20} aria-hidden="true" />
          <span>{toast.text}</span>
          {toast.action && (
            <button className="toast-action" onClick={() => { setToast(null); toast.action.onClick(); }}>{toast.action.label}</button>
          )}
          <button className="toast-close" onClick={() => setToast(null)} aria-label={t("dismiss")}><X size={18} aria-hidden="true" /></button>
          {toast.action && <i className="toast-time" style={{ animationDuration: `${toast.seconds}s` }} aria-hidden="true" />}
        </div>
      )}
    </div>
  );
}
