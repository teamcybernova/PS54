// "To decide": everything that waits for the handler, and the log of all decisions.
import { useState } from "react";
import { Check, CircleCheck, Eye, Hourglass, X } from "lucide-react";
import DecisionDialog from "../components/DecisionDialog.jsx";
import EmptyingButtons from "../components/EmptyingButtons.jsx";
import { ReadingAnswer, readingFacts, SensorFlags } from "../components/SensorFlags.jsx";
import { Empty } from "../components/States.jsx";
import * as api from "../services/api.js";
import { useData } from "../services/DataContext.jsx";
import { formatTime } from "../services/format.js";
import { reasonText, resultText } from "../services/reasons.js";
import { countToDecide } from "../services/toDecide.js";
import { driverOfTruck } from "../fleet/fleet.js";
import { ChecklistsToDecide } from "../fleet/Checklists.jsx";
import LoadChange from "../fleet/LoadChange.jsx";
import { t, tp } from "../i18n/index.js";

// One line of a list on this page: what it is about, the facts, and the buttons.
export function ReviewItem({ title, facts, photoId, details, children }) {
  return (
    <li>
      <div>
        <strong>{title}</strong>
        <span className="review-facts">{facts.filter(Boolean).map((fact) => <span key={fact}>{fact}</span>)}</span>
        {details}
        {photoId && <a href={api.photoAddress(photoId)} target="_blank" rel="noreferrer"><img className="photo" src={api.photoAddress(photoId)} alt={t("photo")} loading="lazy" /></a>}
      </div>
      <div className="button-row">{children}</div>
    </li>
  );
}

const binTitle = ({ binId, location, driverName }) => [binId && `${binId}, ${tp(location ?? "")}`, driverName].filter(Boolean).join(" · ");

function Verifications() {
  const { reviews, run } = useData();
  const [asked, setAsked] = useState(null); // { check, approve } while the handler types the reason
  const waiting = reviews.verifications.filter((check) => check.state === "waiting");
  const toDecide = reviews.verifications.filter((check) => check.state !== "waiting");
  const decide = ({ check, approve }, reason) =>
    run(() => api.decideReview(check.number, approve, reason), `${check.binId}: ${resultText(approve ? "approved" : "rejected")}`);

  return (
    <>
      {toDecide.length > 0 && (
        <section className="panel">
          <h2>{t("checksToDecide")}</h2>
          <ul className="review-list">
            {toDecide.map((check) => (
              <ReviewItem
                key={check.number} title={binTitle(check)}
                facts={[
                  reasonText(check), t("levelBefore", { x: check.baseline }), t("levelNow", { x: check.fillPercentage }),
                  formatTime(check.actionAt),
                ]}
              >
                <button className="button primary" aria-label={`${t("approve")}: ${check.binId}`} onClick={() => setAsked({ check, approve: true })}><Check size={17} aria-hidden="true" /> {t("approve")}</button>
                <button className="button" aria-label={`${t("reject")}: ${check.binId}`} onClick={() => setAsked({ check, approve: false })}><X size={17} aria-hidden="true" /> {t("reject")}</button>
              </ReviewItem>
            ))}
          </ul>
        </section>
      )}
      {waiting.length > 0 && (
        <section className="panel">
          <h2><Hourglass size={20} aria-hidden="true" /> {t("runningChecks")}</h2>
          <ul className="review-list">
            {waiting.map((check) => (
              <ReviewItem
                key={check.number} title={binTitle(check)}
                facts={[t("levelBefore", { x: check.baseline }), t("levelNow", { x: check.fillPercentage }), t("readingsSoFar", { n: Math.min(3, check.readings.length) })]}
              >
                {!check.isReal && <EmptyingButtons id={check.binId} />}
              </ReviewItem>
            ))}
          </ul>
        </section>
      )}
      {asked && <DecisionDialog binId={asked.check.binId} approve={asked.approve} onDecide={(reason) => decide(asked, reason)} onClose={() => setAsked(null)} />}
    </>
  );
}

// What the handler can do about each kind of problem.
const CHOICES = {
  blocked: ["keep", "release", "hold"], damaged: ["keep", "release", "hold"],
  truckFull: ["full", "release", "keep"], breakdown: ["releaseAll", "release", "keep"],
};

function Problems() {
  const { reviews: { problems }, run } = useData();
  if (problems.length === 0) return null;
  return (
    <section className="panel">
      <h2>{t("cantCollect")}</h2>
      <ul className="review-list">
        {problems.map((problem) => (
          <ReviewItem key={problem.number} title={binTitle(problem)} photoId={problem.photoId} facts={[t(`problem_${problem.type}`), t("levelNow", { x: problem.fillPercentage }), ...readingFacts(problem), formatTime(problem.actionAt)]}>
            {CHOICES[problem.type].map((decision, index) => (
              <button
                key={decision} className={index === 0 ? "button primary" : "button"} aria-label={`${t(`do_${decision}`)}: ${problem.binId}`}
                onClick={() => run(() => api.decideProblem(problem.number, decision), `${problem.binId}: ${t(`do_${decision}`)}`)}
              >
                {t(`do_${decision}`)}
              </button>
            ))}
            <ReadingAnswer kind="problems" item={problem} />
          </ReviewItem>
        ))}
      </ul>
    </section>
  );
}

// Who got the dustbins of a driver who was away, and how full their trucks are now.
const AutoLoads = ({ loads, fleet }) => Object.entries(loads).map(([id, load]) => (
  <div key={id} className="auto-load">
    <span className="handover-to"><span aria-hidden="true">→</span> {fleet.drivers.find((driver) => driver.id === id)?.name ?? id}</span> · {t("stops", { x: load.stops })}
    <LoadChange load={load} />
  </div>
));

function Alerts() {
  const { reviews, fleet, run } = useData();
  const alerts = reviews.alerts.filter((alert) => alert.kind !== "driverAway"); // AwayAlerts.jsx shows those
  if (alerts.length === 0) return null;
  return (
    <section className="panel">
      <h2>{t("alerts")}</h2>
      <ul className="review-list">
        {alerts.map((alert) => (
          <ReviewItem
            key={alert.number} title={binTitle(alert)} facts={[t(alert.kind === "autoAssigned" ? "autoAssigned" : `alert_${alert.kind}`), formatTime(alert.createdAt)]}
            details={alert.kind === "autoAssigned" && <AutoLoads loads={alert.details.loads} fleet={fleet} />}
          >
            <button className="button" aria-label={`${t("seen")}: ${alert.binId ?? alert.driverName ?? ""}`} onClick={() => run(() => api.markAlertSeen(alert.number), t("seen"))}><Check size={17} aria-hidden="true" /> {t("seen")}</button>
          </ReviewItem>
        ))}
      </ul>
    </section>
  );
}

// Each person who reported it sent a photo, and was so far from the dustbin.
const ReportPhotos = ({ photos }) => (
  <ul className="report-photos">
    {photos.map(({ photoId, distanceM }) => (
      <li key={photoId}>
        <a href={api.photoAddress(photoId)} target="_blank" rel="noreferrer"><img className="photo" src={api.photoAddress(photoId)} alt={t("fromBin", { x: distanceM })} loading="lazy" /></a>
        <small>{t("fromBin", { x: distanceM })}</small>
      </li>
    ))}
  </ul>
);

const DECISIONS = { review: "ticket_inReview", collect: "do_collect", done: "do_done", rejected: "ticket_rejected" };

function CitizenReports() {
  const { reviews: { reports }, run } = useData();
  if (reports.length === 0) return null;
  const decide = (report, decision) => run(() => api.decideReport(report.number, decision), `${report.binId}: ${t(DECISIONS[decision])}`);
  return (
    <section className="panel">
      <h2>{t("citizenReports")}</h2>
      <ul className="review-list">
        {reports.map((report) => (
          <ReviewItem
            key={report.number} title={binTitle(report)} photoId={report.photos.length === 0 && report.photoId}
            details={<ReportPhotos photos={report.photos} />}
            facts={[t(`report_${report.kind}`), report.reviewAt && t("ticket_inReview"), t("reportedTimes", { n: report.count }), t("levelNow", { x: report.fillPercentage }), ...readingFacts(report), formatTime(report.lastAt)]}
          >
            {!report.reviewAt && <button className="button" aria-label={`${t("startReview")}: ${report.binId}`} onClick={() => decide(report, "review")}><Eye size={17} aria-hidden="true" /> {t("startReview")}</button>}
            {["Pending", "Collected"].includes(report.status) && (
              <button className="button primary" aria-label={`${t("do_collect")}: ${report.binId}`} onClick={() => decide(report, "collect")}>{t("do_collect")}</button>
            )}
            <button className="button" aria-label={`${t("do_done")}: ${report.binId}`} onClick={() => decide(report, "done")}><Check size={17} aria-hidden="true" /> {t("do_done")}</button>
            <button className="button" aria-label={`${t("reject")}: ${report.binId}`} onClick={() => decide(report, "rejected")}><X size={17} aria-hidden="true" /> {t("reject")}</button>
            <ReadingAnswer kind="citizen-reports" item={report} />
          </ReviewItem>
        ))}
      </ul>
    </section>
  );
}

// Drivers who say that their truck is empty, without GPS at the depot.
function Unloadings() {
  const { fleet, run } = useData();
  const asked = fleet.trucks.filter((truck) => truck.unloadAskedAt);
  if (asked.length === 0) return null;
  return (
    <section className="panel">
      <h2>{t("unloadAsked")}</h2>
      <ul className="review-list">
        {asked.map((truck) => (
          <ReviewItem
            key={truck.id} title={[truck.plate, driverOfTruck(fleet, truck.id)?.name].filter(Boolean).join(" · ")}
            facts={[t("litres", { x: Math.round(truck.collectedL) }), formatTime(truck.unloadAskedAt)]}
          >
            <button
              className="button primary" aria-label={`${t("confirmUnloaded")}: ${truck.plate}`}
              onClick={() => run(() => api.confirmUnloaded(truck.id), t("unloadedToast", { id: truck.plate }))}
            >
              <Check size={17} aria-hidden="true" /> {t("confirmUnloaded")}
            </button>
          </ReviewItem>
        ))}
      </ul>
    </section>
  );
}

function DecisionLog() {
  const { log } = useData().reviews;
  return (
    <section className="panel">
      <h2>{t("decisionLog")}</h2>
      {log.length === 0 ? <p className="muted">{t("logEmpty")}</p> : (
        <div className="table-wrap rows">
          <table className="card-table">
            <thead><tr>{["time", "bin", "driverName", "result", "decidedBy"].map((key) => <th key={key}>{t(key)}</th>)}</tr></thead>
            <tbody>
              {log.map((row) => (
                <tr key={row.number}>
                  <td data-label={t("time")}>{formatTime(row.at)}</td>
                  <td data-label={t("bin")}>{row.binId ? `${row.binId}, ${tp(row.location ?? "")}` : "-"}</td>
                  <td data-label={t("driverName")}>{[row.fromName, row.driverName].filter(Boolean).join(" → ") || "-"}</td>
                  <td data-label={t("result")}>
                    <span>
                      <strong>{resultText(row.result, row.reason, row.driverName)}</strong>
                      {row.baseline !== null && <span className="number"> {row.baseline}%{row.level !== null && ` → ${row.level}%`}</span>}
                      {reasonText(row) && <small className="cell-note">{reasonText(row)}</small>}
                      {row.note && <small className="cell-note">{t("reason")}: <bdi>{row.note}</bdi></small>}
                    </span>
                  </td>
                  <td data-label={t("decidedBy")}>{{ sensor: t("sensor"), system: "CivicLoop", gps: "GPS", handler: t("roleHandler") }[row.actor] ?? row.actor}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export default function ReviewsPage() {
  const data = useData();
  const nothing = countToDecide(data) === 0 && data.reviews.verifications.length === 0;
  return (
    <>
      <header className="page-header"><h1>{t("reviews")}</h1></header>
      {nothing && <section className="panel"><Empty Icon={CircleCheck} text={t("nothingToDecide")} /></section>}
      <Alerts />
      <ChecklistsToDecide Item={ReviewItem} />
      <SensorFlags Item={ReviewItem} />
      <Problems />
      <CitizenReports />
      <Verifications />
      <Unloadings />
      <DecisionLog />
    </>
  );
}
