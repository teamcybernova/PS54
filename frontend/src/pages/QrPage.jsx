// QR codes to print and put on the dustbins: /qr-codes, or only one with ?bin=B001.
import { useMemo } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowLeft, Printer } from "lucide-react";
import qrcode from "qrcode-generator";
import { useData } from "../services/DataContext.jsx";
import { t, tp } from "../i18n/index.js";

// One path of small squares, so it stays sharp at every size.
function QrCode({ text, label }) {
  const { size, path } = useMemo(() => {
    const code = qrcode(0, "M"); // 0: the smallest size that fits. M: still works when a little dirty
    code.addData(text);
    code.make();
    const count = code.getModuleCount();
    const cells = Array.from({ length: count * count }, (_, i) => [i % count, Math.floor(i / count)]).filter(([x, y]) => code.isDark(y, x));
    return { size: count, path: cells.map(([x, y]) => `M${x} ${y}h1v1h-1z`).join("") };
  }, [text]);
  return (
    <svg className="qr" viewBox={`-4 -4 ${size + 8} ${size + 8}`} role="img" aria-label={label} shapeRendering="crispEdges">
      <path className="qr-paper" d={`M-4 -4h${size + 8}v${size + 8}h-${size + 8}z`} /><path className="qr-ink" d={path} />
    </svg>
  );
}

export default function QrPage() {
  const { bins, settings } = useData();
  const [params] = useSearchParams();
  const only = params.get("bin");
  const shown = only ? bins.filter((bin) => bin.id === only) : bins;
  const address = settings.limits.publicUrl || window.location.origin;
  const isLocal = /\/\/(localhost|127\.|\[::1\])/.test(address);

  return (
    <>
      <Link to={only ? `/bins/${only}` : "/bins"} className="back"><ArrowLeft size={18} aria-hidden="true" /> {t("dustbins")}</Link>
      <header className="page-header">
        <h1>{t("qrCodes")}</h1>
        <button className="button primary" onClick={() => window.print()}><Printer size={18} aria-hidden="true" /> {t("print")}</button>
      </header>
      <p className="muted qr-help">{t("qrNote")} <span dir="ltr">{address}</span></p>
      {isLocal && <p className="field-error qr-help" role="status">{t("qrLocal")} <Link to="/settings">{t("settings")}</Link></p>}
      <ul className="qr-list">
        {shown.map((bin) => (
          <li key={bin.id}>
            <strong>{t("reportBin")}</strong>
            <QrCode text={`${address}/report/${encodeURIComponent(bin.id)}`} label={`${t("qrCodes")}: ${bin.id}`} />
            <span>{bin.id} · {tp(bin.location)}</span>
          </li>
        ))}
      </ul>
    </>
  );
}
