// Citizens follow a report with its ticket number: /track, or /track/1234567890. No login.
import { useEffect, useState } from "react";
import { CircleCheck, CircleX, Hourglass, Inbox, Search } from "lucide-react";
import PublicPage, { usePublicLanguage } from "../components/PublicPage.jsx";
import * as api from "../services/api.js";
import { formatTime } from "../services/format.js";
import { t, tp } from "../i18n/index.js";

const ICONS = { received: Inbox, inReview: Hourglass, resolved: CircleCheck, rejected: CircleX };

export default function TrackPage() {
  const first = (location.pathname.split("/")[2] ?? "").replace(/\D/g, "");
  const [language, setLanguage] = usePublicLanguage();
  const [ticket, setTicket] = useState(first);
  const [report, setReport] = useState(null);
  const [error, setError] = useState("");

  async function show(event) {
    event?.preventDefault();
    try {
      const found = await api.trackReport(ticket.replace(/\D/g, ""));
      setError("");
      setReport(found);
    } catch (problem) {
      setReport(null);
      setError(problem.message);
    }
  }
  useEffect(() => { if (first) show(); }, []);

  const Icon = report && ICONS[report.status];
  return (
    <PublicPage title={t("trackReport")} language={language} onLanguage={setLanguage}>
      <form onSubmit={show}>
        <label className="field">
          {t("ticket")}
          <input value={ticket} onChange={(event) => setTicket(event.target.value)} inputMode="numeric" autoComplete="off" maxLength={14} required dir="ltr" />
        </label>
        <button className="button primary" disabled={!/\d/.test(ticket)}><Search size={18} aria-hidden="true" /> {t("showStatus")}</button>
      </form>
      {error && <p className="field-error" role="alert">{error}</p>}
      {report && (
        <div className="sent" role="status">
          <p><Icon size={40} aria-hidden="true" /></p>
          <p className="ticket-status">{t(`ticket_${report.status}`)}</p>
          <p className="muted">{t(`report_${report.kind}`)} · {tp(report.location)}, {report.binId} · {formatTime(report.createdAt)}</p>
        </div>
      )}
    </PublicPage>
  );
}
