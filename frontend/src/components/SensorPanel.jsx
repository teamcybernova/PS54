// On the page of one dustbin: which sensor it has, whether that works, and its reading history.
import { useEffect, useState } from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Copy, KeyRound, Radio, Unplug } from "lucide-react";
import ConfirmDialog from "./ConfirmDialog.jsx";
import Dialog from "./Dialog.jsx";
import { SensorState } from "./Labels.jsx";
import * as api from "../services/api.js";
import { useData } from "../services/DataContext.jsx";
import { formatTime } from "../services/format.js";
import { t } from "../i18n/index.js";

// The key is only known right after it was made.
function KeyDialog({ deviceKey, onClose }) {
  const [copied, setCopied] = useState(false);
  return (
    <Dialog title={t("deviceKey")} onClose={onClose}>
      <p>{t("keyOnce")}</p>
      <p className="dialog-detail" dir="ltr"><code>{deviceKey}</code></p>
      <div className="dialog-buttons">
        {navigator.clipboard && (
          <button className="button" onClick={() => navigator.clipboard.writeText(deviceKey).then(() => setCopied(true))}>
            <Copy size={17} aria-hidden="true" /> {t(copied ? "copied" : "copy")}
          </button>
        )}
        <button className="button primary" onClick={onClose}>{t("continue")}</button>
      </div>
    </Dialog>
  );
}

export default function SensorPanel({ bin }) {
  const { sensor } = bin;
  const { run, refresh, setToast } = useData();
  const isReal = sensor.type === "real";
  const [form, setForm] = useState({ emptyCm: String(sensor.emptyCm ?? 100), fullCm: String(sensor.fullCm ?? 20) });
  const [error, setError] = useState("");
  const [connecting, setConnecting] = useState(false);
  const open = isReal || connecting; // the form for the distances
  const [deviceKey, setDeviceKey] = useState(null);
  const [asking, setAsking] = useState(null); // "newKey" or "remove"

  async function save(event) {
    event.preventDefault();
    try {
      const { key } = await api.saveSensor(bin.id, { emptyCm: Number(form.emptyCm), fullCm: Number(form.fullCm) });
      setError("");
      await refresh();
      if (key) setDeviceKey(key);
      else setToast({ text: t("savedToast", { id: t("sensor") }) });
    } catch (problem) {
      setError(problem.message);
    }
  }

  const field = (name) => (
    <label className="field">
      {t(name)}
      <input
        type="number" step="any" min="2" max="400" value={form[name]} aria-invalid={Boolean(error)}
        onChange={(event) => { setForm({ ...form, [name]: event.target.value }); setError(""); }}
      />
    </label>
  );

  return (
    <div className="panel">
      <div className="panel-header">
        <h2>{t("sensor")}</h2>
        <SensorState sensor={sensor} />
      </div>
      <p>{t(isReal ? "sensorReal" : "sensorSimulated")}{isReal && sensor.lastReadingAt && `. ${t("lastReading")}: ${formatTime(sensor.lastReadingAt)}`}</p>
      {!open && <button className="button" onClick={() => setConnecting(true)}><Radio size={17} aria-hidden="true" /> {t("connectSensor")}</button>}
      {open && (
        <form onSubmit={save} noValidate>
          <div className="field-pair">{field("emptyCm")}{field("fullCm")}</div>
          {error && <p className="field-error" role="alert">{error}</p>}
          <div className="button-row">
            <button className="button primary">{isReal ? t("save") : t("connectSensor")}</button>
            {isReal && <button type="button" className="button" onClick={() => setAsking("newKey")}><KeyRound size={17} aria-hidden="true" /> {t("newKey")}</button>}
            {isReal && <button type="button" className="button" onClick={() => setAsking("remove")}><Unplug size={17} aria-hidden="true" /> {t("removeSensor")}</button>}
          </div>
        </form>
      )}

      {asking === "newKey" && (
        <ConfirmDialog
          title={t("newKey")} text={t("newKeyText")} action={t("newKey")} onClose={() => setAsking(null)}
          onConfirm={() => api.newSensorKey(bin.id).then(({ key }) => setDeviceKey(key), (problem) => setToast({ text: problem.message, isError: true }))}
        />
      )}
      {asking === "remove" && (
        <ConfirmDialog
          title={t("removeSensor")} text={t("removeSensorText", { id: bin.id })} action={t("removeSensor")} onClose={() => setAsking(null)}
          onConfirm={async () => { if (await run(() => api.removeSensor(bin.id), t("savedToast", { id: bin.id }))) setConnecting(false); }}
        />
      )}
      {deviceKey && <KeyDialog deviceKey={deviceKey} onClose={() => setDeviceKey(null)} />}
    </div>
  );
}

const text = { fill: "var(--teal)", fontSize: 13 };

export function ReadingHistory({ bin }) {
  const [readings, setReadings] = useState(null);
  useEffect(() => {
    let closed = false;
    api.getReadings(bin.id).then((rows) => { if (!closed) setReadings(rows); }).catch(() => {});
    return () => { closed = true; };
  }, [bin]); // a new object after every refresh

  const used = (readings ?? []).filter((row) => row.accepted).reverse().map((row) => ({ level: row.level, at: Date.parse(row.at) }));
  const ignored = (readings ?? []).filter((row) => !row.accepted).length;
  return (
    <section className="panel">
      <h2>{t("history")}</h2>
      {used.length === 0 ? <p className="muted">{t(readings ? "noReadings" : "loading")}</p> : (
        <ResponsiveContainer width="100%" height={240}>
          <LineChart data={used} margin={{ top: 8, left: -8, right: 16 }}>
            <CartesianGrid vertical={false} stroke="var(--line)" />
            <XAxis
              dataKey="at" type="number" domain={["dataMin", "dataMax"]} tick={text} minTickGap={60} tickLine={false} axisLine={{ stroke: "var(--edge)" }}
              tickFormatter={(at) => formatTime(at, true)}
            />
            <YAxis domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} unit="%" axisLine={false} tickLine={false} tick={text} />
            <Tooltip labelFormatter={(at) => formatTime(at)} formatter={(value) => [`${value}%`, t("fillLevel")]} itemStyle={{ color: "var(--teal)" }} />
            <Line type="stepAfter" dataKey="level" stroke="var(--teal)" strokeWidth={2} dot={used.length < 40 && { r: 3 }} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      )}
      {ignored > 0 && <p className="muted">{t("ignoredReadings", { n: ignored })}</p>}
    </section>
  );
}
