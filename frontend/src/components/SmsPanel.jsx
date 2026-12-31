// SMS on the Settings page: who gets the messages about overflow, and what was sent last.
import { useEffect, useState } from "react";
import * as api from "../services/api.js";
import { useData } from "../services/DataContext.jsx";
import { formatTime } from "../services/format.js";
import { t } from "../i18n/index.js";

// One text setting with its own button.
export function TextSetting({ name, ...input }) {
  const { settings, run } = useData();
  const [value, setValue] = useState(settings.limits[name]);
  return (
    <form onSubmit={(event) => { event.preventDefault(); run(() => api.saveSettings({ [name]: value }), t("savedToast", { id: t(name) })); }} noValidate>
      <label className="field">{t(name)}<input dir="ltr" maxLength={200} value={value} onChange={(event) => setValue(event.target.value)} {...input} /></label>
      <button className="button primary">{t("save")}</button>
    </form>
  );
}

const STATUS = { waiting: "smsWaiting", sending: "smsWaiting", sent: "smsSentOk", logged: "smsLogged", failed: "smsFailed" };

export default function SmsPanel() {
  const { bins } = useData(); // new after every refresh
  const [sms, setSms] = useState(null);
  useEffect(() => { api.getSms().then(setSms, () => {}); }, [bins]);
  return (
    <section className="panel">
      <h2>SMS {sms && <span className="badge">{sms.isTest ? t("smsTest") : sms.provider}</span>}</h2>
      <p className="muted">{t(sms?.isTest === false ? "smsNote" : "smsTestNote")}</p>
      <TextSetting name="handlerPhones" placeholder="+919800000000" type="tel" />
      {sms?.messages.length > 0 && (
        <ul className="visit-list sms-list">
          {sms.messages.map((message) => (
            <li key={message.number}>
              <span><bdi dir="ltr">{message.phone}</bdi><small className="cell-note">{message.text}</small>{message.error && <small className="field-error">{message.error}</small>}</span>
              <span className="muted">{t(STATUS[message.status])} · {formatTime(message.createdAt, true)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
