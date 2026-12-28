// Asks for a name and a language. There is no password: it only personalises the site.
import { useState } from "react";
import { Search } from "lucide-react";
import logo from "../assets/bin.svg";
import { LANGUAGES, setLanguage, t } from "../i18n/index.js";

export default function Login({ initial, onLogin }) {
  const [name, setName] = useState(initial?.name ?? "");
  const [code, setCode] = useState(initial?.code ?? "en");
  const [query, setQuery] = useState("");
  const [applied, setApplied] = useState("");
  const [error, setError] = useState(false);
  setLanguage(code); // the page changes as soon as a language is picked

  const words = applied.trim().toLowerCase();
  const shown = LANGUAGES.filter((l) => l.name.toLowerCase().includes(words) || l.native.toLowerCase().includes(words));

  function submit(event) {
    event.preventDefault();
    if (!name.trim()) return setError(true);
    onLogin({ name: name.trim(), code });
  }

  return (
    <div className="login">
      <div className="panel login-card">
        <img src={logo} alt="" width="48" height="48" />
        <h1>{t("welcome")}</h1>
        <p className="muted">{t("app")}</p>

        <form id="login" onSubmit={submit} noValidate>
          <label className="field">
            {t("yourName")}
            <input value={name} maxLength={40} autoFocus aria-invalid={error} onChange={(e) => { setName(e.target.value); setError(false); }} />
            {error && <span className="field-error">{t("enterName")}</span>}
          </label>
        </form>

        <h2>{t("chooseLanguage")}</h2>
        <form className="language-search" role="search" onSubmit={(e) => { e.preventDefault(); setApplied(query); }}>
          <input
            type="search" value={query} aria-label={t("search")}
            onChange={(e) => { setQuery(e.target.value); setApplied(e.target.value); }}
          />
          <button className="button"><Search size={17} aria-hidden="true" /> {t("search")}</button>
        </form>

        <div className="language-list" role="radiogroup" aria-label={t("chooseLanguage")}>
          {shown.map((l) => (
            <label key={l.code} className={l.code === code ? "selected" : ""}>
              <input type="radio" name="language" value={l.code} checked={l.code === code} onChange={() => setCode(l.code)} />
              <span lang={l.code}>{l.native}</span>
              <small>{l.name}</small>
            </label>
          ))}
          {shown.length === 0 && <p className="muted">{t("noLanguage")}</p>}
        </div>

        <button className="button primary" form="login">{t("continue")}</button>
      </div>
    </div>
  );
}
