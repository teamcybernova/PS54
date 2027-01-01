// Opened by the QR code on a dustbin. No login. A report needs a live photo and a phone at the dustbin;
// the backend checks both.
import { useEffect, useState } from "react";
import { CircleCheck, Send } from "lucide-react";
import LiveCamera from "../components/LiveCamera.jsx";
import PublicPage, { usePublicLanguage } from "../components/PublicPage.jsx";
import { Loading } from "../components/States.jsx";
import * as api from "../services/api.js";
import { locate } from "../services/locate.js";
import { t, tp } from "../i18n/index.js";

export default function CitizenPage() {
  const id = decodeURIComponent(location.pathname.split("/")[2] ?? "");
  const [language, setLanguage] = usePublicLanguage();
  const [bin, setBin] = useState(null);
  const [form, setForm] = useState({ kind: "", website: "" });
  const [taken, setTaken] = useState(null); // the live photo
  const [busy, setBusy] = useState(false);
  const [ticket, setTicket] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    api.getPublicBin(id).then(setBin, (problem) => setError(problem.status === 404 ? t("missingBin", { id }) : problem.message));
  }, [id]);

  async function send(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const place = await locate().catch((problem) => { throw new Error(t(problem.message === "insecure" ? "cameraInsecure" : "needsGps")); });
      const { photo, token } = taken;
      setTicket((await api.sendReport(bin.id, { ...form, ...place, photo, token })).ticket);
    } catch (problem) {
      if (problem.code === "photoExpired") setTaken(null);
      setError(problem.message);
    }
    setBusy(false);
  }

  return (
    <PublicPage title={t("reportBin")} language={language} onLanguage={setLanguage}>
      {bin && <p><strong>{tp(bin.location)}</strong> · {bin.id}</p>}
      {!bin && !error && <Loading />}

      {ticket && (
        <div className="sent" role="status">
          <p><CircleCheck size={40} aria-hidden="true" /></p>
          <p>{t("reportThanks")}</p>
          <p>{t("ticket")}</p>
          <p className="ticket-number" dir="ltr">{ticket}</p>
          <p className="muted">{t("ticketKeep")}</p>
        </div>
      )}
      {bin && !ticket && (
        <form onSubmit={send}>
          <fieldset className="choices" disabled={busy}>
            <legend className="hidden-label">{t("whatIsWrong")}</legend>
            {["overflow", "damage"].map((kind) => (
              <label key={kind}>
                <input type="radio" name="kind" required checked={form.kind === kind} onChange={() => setForm({ ...form, kind })} /> {t(`report_${kind}`)}
              </label>
            ))}
          </fieldset>
          <LiveCamera binId={bin.id} taken={taken} onTaken={(photo) => { setTaken(photo); setError(""); }} disabled={busy} />
          {/* People cannot see this box. A robot that fills it in is ignored. */}
          <input className="hidden-label" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" value={form.website} onChange={(event) => setForm({ ...form, website: event.target.value })} />
          <button className={taken ? "button primary" : "button"} disabled={!form.kind || !taken || busy}><Send size={18} aria-hidden="true" /> {t("sendReport")}</button>
          {busy && <p role="status">{t("findingGps")}</p>}
          {error && <p className="field-error" role="alert">{error}</p>}
          <p className="muted">{t("locationOnce")} {t("reportPrivacy")}</p>
        </form>
      )}
      {!bin && error && <p className="field-error" role="alert">{error}</p>}
      <p><a href={ticket ? `/track/${ticket}` : "/track"}>{t("trackReport")}</a></p>
    </PublicPage>
  );
}
