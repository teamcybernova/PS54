// Opened by the QR code on a dustbin. No login, and it does not ask for the location.
import { useEffect, useState } from "react";
import { CircleCheck, Send } from "lucide-react";
import PhotoInput from "../components/PhotoInput.jsx";
import { Loading } from "../components/States.jsx";
import logo from "../assets/logo.png";
import * as api from "../services/api.js";
import { LANGUAGES, setLanguage, t, tp } from "../i18n/index.js";

const LANGUAGE_KEY = "language";
const isKnown = (code) => LANGUAGES.some((language) => language.code === code);
// The language of the phone, unless one was chosen here before.
const firstLanguage = () =>
  [localStorage.getItem(LANGUAGE_KEY), ...(navigator.languages ?? []).map((code) => code.split("-")[0])].find(isKnown) ?? "en";

export default function CitizenPage() {
  const id = decodeURIComponent(location.pathname.split("/")[2] ?? "");
  const [language, chooseLanguage] = useState(firstLanguage);
  const [bin, setBin] = useState(null);
  const [form, setForm] = useState({ kind: "", website: "" });
  const [photo, setPhoto] = useState(null);
  const [state, setState] = useState("open"); // "open", "busy" or "sent"
  const [error, setError] = useState("");
  setLanguage(language);

  useEffect(() => {
    api.getPublicBin(id).then(setBin, (problem) => setError(problem.status === 404 ? t("missingBin", { id }) : problem.message));
  }, [id]);

  async function send(event) {
    event.preventDefault();
    setState("busy");
    setError("");
    try {
      await api.sendReport(bin.id, { ...form, ...(photo && { photo }) });
      setState("sent");
    } catch (problem) {
      setError(problem.message);
      setState("open");
    }
  }

  return (
    <div className="login">
      <main className="panel login-card citizen">
        <img src={logo} alt="CivicLoop" width="72" height="72" />
        <h1>{t("reportBin")}</h1>
        {bin && <p><strong>{tp(bin.location)}</strong> · {bin.id}</p>}
        {error && <p className="field-error" role="alert">{error}</p>}
        {!bin && !error && <Loading />}

        {state === "sent" && <p className="sent" role="status"><CircleCheck size={40} aria-hidden="true" /> {t("reportThanks")}</p>}
        {bin && state !== "sent" && (
          <form onSubmit={send}>
            <fieldset className="choices">
              <legend className="hidden-label">{t("whatIsWrong")}</legend>
              {["overflow", "damage"].map((kind) => (
                <label key={kind}>
                  <input type="radio" name="kind" required checked={form.kind === kind} onChange={() => setForm({ ...form, kind })} /> {t(`report_${kind}`)}
                </label>
              ))}
            </fieldset>
            <PhotoInput onChange={setPhoto} />
            {/* People cannot see this box. A robot that fills it in is ignored. */}
            <input className="hidden-label" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" value={form.website} onChange={(event) => setForm({ ...form, website: event.target.value })} />
            <button className="button primary" disabled={!form.kind || state === "busy"}><Send size={18} aria-hidden="true" /> {t("sendReport")}</button>
            <p className="muted">{t("reportPrivacy")}</p>
          </form>
        )}

        <label className="field">
          {t("changeLanguage")}
          <select value={language} onChange={(event) => { localStorage.setItem(LANGUAGE_KEY, event.target.value); chooseLanguage(event.target.value); }}>
            {LANGUAGES.map(({ code, native }) => <option key={code} value={code}>{native}</option>)}
          </select>
        </label>
      </main>
    </div>
  );
}
