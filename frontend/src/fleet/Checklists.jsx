// Shift checklists for the handler: the message on every page, the decision, and the history.
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Check, ClipboardCheck, TriangleAlert, X } from "lucide-react";
import { PARTS } from "../components/ChecklistDialog.jsx";
import DecisionDialog from "../components/DecisionDialog.jsx";
import { Empty, Loading } from "../components/States.jsx";
import { playAlarm } from "../services/alarm.js";
import * as api from "../services/api.js";
import { useData } from "../services/DataContext.jsx";
import { formatTime } from "../services/format.js";
import { t } from "../i18n/index.js";

const HEARD_KEY = "heardChecklists"; // so loading the page again does not repeat the sound
const failed = ({ items }) => PARTS.filter((part) => !items[part]);
const failedText = (check) => (failed(check).length > 0 ? failed(check).map((part) => t(`part_${part}`)).join(", ") : t("repaired"));

export function ChecklistAlerts() {
  const { reviews: { checklists } } = useData();
  const heard = useRef(new Set(JSON.parse(sessionStorage.getItem(HEARD_KEY) ?? "[]")));
  const numbers = checklists.map((check) => check.number).join();

  useEffect(() => {
    const isNew = checklists.some((check) => !heard.current.has(check.number));
    heard.current = new Set(checklists.map((check) => check.number));
    sessionStorage.setItem(HEARD_KEY, JSON.stringify([...heard.current]));
    if (isNew) playAlarm();
  }, [numbers]);

  return (
    <div className="help-banners">
      {checklists.map((check) => (
        <div key={check.number} className="banner" role="alert">
          <p>
            <TriangleAlert size={20} aria-hidden="true" />
            <span>{failed(check).length > 0 ? t("checklistAlert", { name: check.driverName }) : `${check.driverName}: ${t("repaired")}`}<small className="away-cause">{check.plate} · {failedText(check)}</small></span>
          </p>
          <Link className="button primary" to="/reviews">{t("reviews")}</Link>
        </div>
      ))}
    </div>
  );
}

// Item: one line of the page "To decide".
export function ChecklistsToDecide({ Item }) {
  const { reviews: { checklists }, run } = useData();
  const [asked, setAsked] = useState(null); // { check, approve } while the handler types the reason
  if (checklists.length === 0) return null;
  return (
    <section className="panel">
      <h2>{t("checklist")}</h2>
      <ul className="review-list">
        {checklists.map((check) => (
          <Item key={check.number} title={`${check.driverName} · ${check.plate}`} facts={[failedText(check), formatTime(check.createdAt)]} details={check.note && <p><bdi>{check.note}</bdi></p>}>
            <button className="button primary" aria-label={`${t("approve")}: ${check.driverName}`} onClick={() => setAsked({ check, approve: true })}><Check size={17} aria-hidden="true" /> {t("approve")}</button>
            <button className="button" aria-label={`${t("reject")}: ${check.driverName}`} onClick={() => setAsked({ check, approve: false })}><X size={17} aria-hidden="true" /> {t("reject")}</button>
          </Item>
        ))}
      </ul>
      {asked && (
        <DecisionDialog
          binId={asked.check.driverName} approve={asked.approve} onClose={() => setAsked(null)}
          onDecide={(reason) => run(() => api.decideChecklist(asked.check.number, asked.approve, reason), `${asked.check.driverName}: ${t(asked.approve ? "resApproved" : "resRejected")}`)}
        />
      )}
    </section>
  );
}

const STATES = { passed: "passed", waiting: "ticket_inReview", approved: "resApproved", rejected: "resRejected" };

export function ChecklistHistory() {
  const { nextUpdateAt } = useData();
  const [checks, setChecks] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => { api.getChecklists().then(setChecks, (problem) => setError(problem.message)); }, [nextUpdateAt]);

  return (
    <section className="panel">
      <h2>{t("checklist")}</h2>
      {error && <p className="field-error" role="alert">{error}</p>}
      {!checks && !error && <Loading />}
      {checks?.length === 0 && <Empty Icon={ClipboardCheck} text={t("noChecklists")} />}
      {checks?.length > 0 && (
        <div className="table-wrap rows">
          <table className="card-table">
            <thead><tr>{["time", "driverName", "truck", ...PARTS.map((part) => `part_${part}`), "result"].map((key) => <th key={key}>{t(key)}</th>)}</tr></thead>
            <tbody>
              {checks.map((check) => (
                <tr key={check.number}>
                  <td data-label={t("time")}>{formatTime(check.createdAt)}</td>
                  <td data-label={t("driverName")}>{check.driverName}</td>
                  <td data-label={t("truck")}><span dir="ltr">{check.plate}</span></td>
                  {PARTS.map((part) => <td key={part} data-label={t(`part_${part}`)}>{check.items[part] ? t("partOk") : <strong className="bad-part">{t("partBad")}</strong>}</td>)}
                  <td data-label={t("result")}>
                    <span>
                      <strong>{t(STATES[check.state])}</strong>
                      {check.note && <small className="cell-note"><bdi>{check.note}</bdi></small>}
                      {check.reason && <small className="cell-note">{check.decidedBy}: <bdi>{check.reason}</bdi></small>}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
