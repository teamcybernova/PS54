import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Activity, ArrowLeft, Pencil, QrCode, Trash2 } from "lucide-react";
import BinForm from "../components/BinForm.jsx";
import BinGauge from "../components/BinGauge.jsx";
import ConfirmDialog from "../components/ConfirmDialog.jsx";
import EmptyingButtons from "../components/EmptyingButtons.jsx";
import SensorPanel, { ReadingHistory } from "../components/SensorPanel.jsx";
import { FlagLabels, isNotYetFull } from "../components/SensorFlags.jsx";
import { OverdueLabel, PriorityLabel, StatusLabel } from "../components/Labels.jsx";
import { formatTime, fullText } from "../services/format.js";
import { useData } from "../services/DataContext.jsx";
import { deleteBin, setStatus, simulateEmptying } from "../services/api.js";
import { t, tv, tp } from "../i18n/index.js";

export default function BinDetails() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { bins, settings, run } = useData();
  const [dialog, setDialog] = useState(null); // "edit" or "delete"

  const bin = bins.find((item) => item.id === id.toUpperCase());
  const isChecked = ["Verifying", "Partly collected"].includes(bin?.status); // then only the review decides
  const back = <Link to="/bins" className="back"><ArrowLeft size={18} aria-hidden="true" /> {t("allBins")}</Link>;
  if (!bin) return <>{back}<p>{t("missingBin", { id })}</p></>;

  return (
    <>
      {back}
      <header className="page-header">
        <h1>{bin.id}, {tp(bin.location)}</h1>
        <div className="button-row">
          <Link className="button" to={`/qr-codes?bin=${bin.id}`}><QrCode size={17} aria-hidden="true" /> {t("qrCodes")}</Link>
          <button className="button" onClick={() => setDialog("edit")}><Pencil size={17} aria-hidden="true" /> {t("edit")}</button>
          <button className="button" onClick={() => setDialog("delete")}><Trash2 size={17} aria-hidden="true" /> {t("delete")}</button>
        </div>
      </header>

      <div className="details">
        <div className="panel details-gauge">
          <BinGauge fill={bin.fillPercentage} priority={bin.priority} />
          <strong>{bin.fillPercentage}%</strong>
          <PriorityLabel priority={bin.priority} />
          <OverdueLabel bin={bin} />
          <FlagLabels bin={bin} />
        </div>

        <div className="panel">
          <dl>
            <dt>{t("status")}</dt><dd><StatusLabel status={bin.status} />{isNotYetFull(bin) && <small className="cell-note">{t("notYetFull")}</small>}</dd>
            <dt>{t("wasteType")}</dt><dd>{t(`waste_${bin.wasteType}`)}</dd>
            <dt>{t("binSize")}</dt><dd>{bin.sizeL}</dd>
            <dt>{t("latitude")}</dt><dd>{bin.latitude}</dd>
            <dt>{t("longitude")}</dt><dd>{bin.longitude}</dd>
            <dt>{t("fullAt")}</dt><dd>{fullText(bin)}</dd>
            <dt>{t("lastUpdated")}</dt><dd>{formatTime(bin.lastUpdated)}</dd>
          </dl>
        </div>

        <div className="panel">
          <h2>{t("changeStatus")}</h2>
          <div className="button-row">
            {settings.statuses.map((status) => (
              <button
                key={status} className="button" disabled={status === bin.status || isChecked}
                onClick={() => run(() => setStatus(bin.id, status), t("statusToast", { id: bin.id, status: tv(status) }))}
              >
                {tv(status)}
              </button>
            ))}
          </div>
          <p className="muted">{t(isChecked ? "beingChecked" : "statusNote")}</p>
          {bin.sensor.type !== "real" && (
            <div className="button-row">
              <EmptyingButtons id={bin.id} />
              <button className="button" disabled={isChecked || 100 - bin.fillPercentage <= settings.limits.suspectJump} onClick={() => run(() => simulateEmptying(bin.id, 100), t("demoJump", { x: 100 }))}>
                <Activity size={17} aria-hidden="true" /> {t("demoJump", { x: 100 })}
              </button>
            </div>
          )}
        </div>
        <SensorPanel bin={bin} />
      </div>
      <ReadingHistory bin={bin} />

      {dialog === "edit" && <BinForm bin={bin} onClose={() => setDialog(null)} />}
      {dialog === "delete" && (
        <ConfirmDialog
          title={t("deleteAsk", { id: bin.id })}
          text={t("deleteText", { id: `${bin.id} (${tp(bin.location)})` })}
          action={t("delete")}
          onConfirm={async () => {
            if (await run(() => deleteBin(bin.id), t("deletedToast", { id: bin.id }))) navigate("/bins");
          }}
          onClose={() => setDialog(null)}
        />
      )}
    </>
  );
}
