// Strange readings: the mark beside a dustbin, the list for the handler, and the question whether the
// reading was right when a citizen or a driver reported something.
import { Check, SearchCheck, TriangleAlert, X } from "lucide-react";
import * as api from "../services/api.js";
import { useData } from "../services/DataContext.jsx";
import { formatTime } from "../services/format.js";
import { flagText, reasonText } from "../services/reasons.js";
import { t, tp } from "../i18n/index.js";

export const FlagLabels = ({ bin }) => (bin.flags ?? []).map((flag) => (
  <span key={flag.number} className={flag.holds ? "badge flag alert" : "badge flag"}><TriangleAlert size={15} aria-hidden="true" /> {flagText(flag.kind)}</span>
));

// High, but the time that makes it full is not over.
export const isNotYetFull = (bin) => bin.status === "Pending" && Boolean(bin.fullSince) && !(bin.flags ?? []).some((flag) => flag.holds);

const CHOICES = {
  jump: [["right", "flagRight", Check], ["wrong", "flagWrong", X]], fast: [["right", "flagRight", Check], ["wrong", "flagWrong", X]],
  cleaning: [["cleaned", "flagCleaned", SearchCheck], ["right", "flagRight", Check]],
};

// Item: the line of a list on the page "To decide".
export function SensorFlags({ Item }) {
  const { reviews: { flags }, run } = useData();
  if (flags.length === 0) return null;
  return (
    <section className="panel">
      <h2>{t("sensorFlags")}</h2>
      <ul className="review-list">
        {flags.map((flag) => (
          <Item
            key={flag.number} title={`${flag.binId}, ${tp(flag.location)}`} photoId={flag.evidence.find((item) => item.photoId)?.photoId}
            facts={[
              flagText(flag.kind), flag.cause && reasonText({ reason: flag.cause }), flag.times && t("fastTimes", { x: flag.times }),
              flag.levelBefore !== null && t("levelBefore", { x: flag.levelBefore }), t("readingThen", { x: flag.level }), formatTime(flag.createdAt),
              ...flag.evidence.map(reasonText),
            ]}
            details={flag.holds && <small className="cell-note">{t("notSent")}</small>}
          >
            {CHOICES[flag.kind].map(([decision, text, Icon], index) => (
              <button
                key={decision} className={index === 0 ? "button primary" : "button"} aria-label={`${t(text)}: ${flag.binId}`}
                onClick={() => run(() => api.decideFlag(flag.number, decision), `${flag.binId}: ${t(text)}`)}
              >
                <Icon size={17} aria-hidden="true" /> {t(text)}
              </button>
            ))}
          </Item>
        ))}
      </ul>
    </section>
  );
}

// What the sensor said when the report came, for the facts of a list.
export const readingFacts = ({ readingLevel, readingAnswer }) =>
  readingLevel === null ? [] : [t("readingThen", { x: readingLevel }), readingAnswer && t(readingAnswer === "right" ? "flagRight" : "flagWrong")];

// kind: "citizen-reports" or "problems"
export function ReadingAnswer({ kind, item }) {
  const { run } = useData();
  if (item.readingLevel === null || item.readingAnswer) return null;
  return [[true, "flagRight", Check], [false, "flagWrong", X]].map(([isRight, text, Icon]) => (
    <button
      key={text} className="button" aria-label={`${t(text)}: ${item.binId}`}
      onClick={() => run(() => api.answerReading(kind, item.number, isRight), `${item.binId}: ${t(text)}`)}
    >
      <Icon size={17} aria-hidden="true" /> {t(text)}
    </button>
  ));
}
