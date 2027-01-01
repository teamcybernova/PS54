// The frame of the pages for citizens, which work without a login: the logo and the choice of a language.
import { useState } from "react";
import logo from "../assets/logo.png";
import { LANGUAGES, setLanguage, t } from "../i18n/index.js";

const LANGUAGE_KEY = "language";
const isKnown = (code) => LANGUAGES.some((language) => language.code === code);
// The language of the phone, unless one was chosen here before.
const firstLanguage = () =>
  [localStorage.getItem(LANGUAGE_KEY), ...(navigator.languages ?? []).map((code) => code.split("-")[0])].find(isKnown) ?? "en";

// Call this first in the page, so that all its texts are in the right language.
export function usePublicLanguage() {
  const [language, choose] = useState(firstLanguage);
  setLanguage(language);
  return [language, (code) => { localStorage.setItem(LANGUAGE_KEY, code); choose(code); }];
}

export default function PublicPage({ title, language, onLanguage, children }) {
  return (
    <div className="login">
      <main className="panel login-card citizen">
        <img src={logo} alt="CivicLoop" width="72" height="72" />
        <h1>{title}</h1>
        {children}
        <label className="field">
          {t("changeLanguage")}
          <select value={language} onChange={(event) => onLanguage(event.target.value)}>
            {LANGUAGES.map(({ code, native }) => <option key={code} value={code}>{native}</option>)}
          </select>
        </label>
      </main>
    </div>
  );
}
