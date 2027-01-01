// Logs in as a driver or as the handler. The language can also be changed here after login.
import { useState } from "react";
import { ClipboardList, Search, Truck } from "lucide-react";
import LocationStatus from "../components/LocationStatus.jsx";
import { useAuth } from "../services/AuthContext.jsx";
import logo from "../assets/logo.png";
import { LANGUAGES, t } from "../i18n/index.js";

export default function Login({ language: code, onLanguage, onDone }) {
  const { user, message, login } = useAuth();
  const [role, setRole] = useState("driver");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState("");
  const [applied, setApplied] = useState("");
  const [error, setError] = useState("");

  const words = applied.trim().toLowerCase();
  const shown = LANGUAGES.filter((l) => l.name.toLowerCase().includes(words) || l.native.toLowerCase().includes(words));

  // The search box shows the chosen language until the user types.
  const chosen = LANGUAGES.find((l) => l.code === code) ?? LANGUAGES.find((l) => l.code === "en");
  const chosenName = chosen.native === chosen.name ? chosen.name : `${chosen.native} (${chosen.name})`;

  // Ends the search, so the box shows the language that was just picked.
  function clearSearch(event) {
    const option = event.currentTarget;
    setQuery("");
    setApplied("");
    requestAnimationFrame(() => option.closest("label")?.scrollIntoView({ block: "nearest" }));
  }

  async function submit(event) {
    event.preventDefault();
    if (user) return onDone(); // only the language was changed
    if (!username.trim() || !password) return setError(t("enterLogin"));
    setBusy(true);
    try {
      await login({ username: username.trim(), password, role });
    } catch (problem) {
      setError(problem.message);
      setBusy(false);
    }
  }

  return (
    <div className="login">
      <div className="panel login-card">
        <img src={logo} alt="" width="88" height="88" />
        <h1>{t("welcome")}</h1>
        <p className="muted">{t("app")}</p>

        <form id="login" onSubmit={submit} noValidate>
          {!user && (
            <>
              <div className="language-list role-list" role="radiogroup" aria-label={t("loginType")}>
                {[["driver", "roleDriver", Truck], ["handler", "roleHandler", ClipboardList]].map(([value, label, Icon]) => (
                  <label key={value} className={value === role ? "selected" : ""}>
                    <input type="radio" name="role" checked={value === role} onChange={() => { setRole(value); setError(""); }} />
                    <span><Icon size={22} aria-hidden="true" /> {t(label)}</span>
                  </label>
                ))}
              </div>
              <label className="field">
                {t("username")}
                <input
                  value={username} maxLength={30} autoFocus autoComplete="username" autoCapitalize="none" spellCheck={false} dir="ltr"
                  onChange={(e) => { setUsername(e.target.value); setError(""); }}
                />
              </label>
              <label className="field">
                {t("password")}
                <input
                  type="password" value={password} maxLength={128} autoComplete="current-password" dir="ltr"
                  onChange={(e) => { setPassword(e.target.value); setError(""); }}
                />
              </label>
              {(error || message) && <p className="field-error" role="alert">{error || message}</p>}
            </>
          )}
        </form>

        <h2>{t("chooseLanguage")}</h2>
        <form className="language-search" role="search" onSubmit={(e) => { e.preventDefault(); setApplied(query); }}>
          <input
            type="search" value={query} aria-label={t("search")} placeholder={chosenName}
            onChange={(e) => { setQuery(e.target.value); setApplied(e.target.value); }}
          />
          <button className="icon-button" aria-label={t("search")} title={t("search")}><Search size={20} aria-hidden="true" /></button>
        </form>

        <div className="language-list" role="radiogroup" aria-label={t("chooseLanguage")}>
          {shown.map((l) => (
            <label key={l.code} className={l.code === code ? "selected" : ""}>
              <input type="radio" name="language" value={l.code} checked={l.code === code} onChange={() => onLanguage(l.code)} onClick={clearSearch} />
              <span lang={l.code}>{l.native}</span>
              <small>{l.name}</small>
            </label>
          ))}
          {shown.length === 0 && <p className="muted">{t("noLanguage")}</p>}
        </div>

        <LocationStatus />

        <button className="button primary" form="login" disabled={busy}>{t(user ? "continue" : "logIn")}</button>
        {!user && <p><a href="/track">{t("trackReport")}</a></p>}
      </div>
    </div>
  );
}
