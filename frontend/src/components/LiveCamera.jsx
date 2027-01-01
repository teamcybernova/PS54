// A photo that is taken now, with the camera inside the page. There is no way to choose a file.
import { useEffect, useRef, useState } from "react";
import { Camera, RotateCcw } from "lucide-react";
import * as api from "../services/api.js";
import { shrinkPhoto } from "../services/photo.js";
import { t } from "../i18n/index.js";

const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

// taken: { photo, token, until } or null. onTaken gets it after the photo was taken, and null when it is too old.
export default function LiveCamera({ binId, taken, onTaken, disabled }) {
  const [isOpen, setOpen] = useState(false);
  const [hasPicture, setPicture] = useState(false); // the camera needs a moment
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [left, setLeft] = useState(0); // seconds to send the photo
  const video = useRef(null);
  const stream = useRef(null);
  const isGone = useRef(false);

  const stop = () => { stream.current?.getTracks().forEach((track) => track.stop()); stream.current = null; };
  useEffect(() => { isGone.current = false; return () => { isGone.current = true; stop(); }; }, []);
  // The video box appears only after the camera has started.
  useEffect(() => { if (isOpen) video.current.srcObject = stream.current; }, [isOpen]);

  useEffect(() => {
    if (!taken) return;
    const tick = () => {
      const seconds = Math.ceil((taken.until - Date.now()) / 1000);
      setLeft(Math.max(0, seconds));
      if (seconds <= 0) { onTaken(null); setError(t("photoExpired")); }
    };
    tick();
    const timer = setInterval(tick, 500);
    return () => clearInterval(timer);
  }, [taken]);

  async function openCamera() {
    setError("");
    onTaken(null);
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) return setError(t("cameraInsecure"));
    setBusy(true);
    try {
      const opened = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 } } });
      stream.current = opened;
      if (isGone.current) return stop(); // the page was left while the browser asked
      setPicture(false);
      setOpen(true);
    } catch (problem) {
      setError(t(problem.name === "NotAllowedError" ? "cameraBlocked" : "cameraNone"));
    }
    setBusy(false);
  }

  async function take() {
    setBusy(true);
    try {
      const photo = await shrinkPhoto(video.current);
      const asked = Date.now();
      const { token, seconds } = await api.startReport(binId);
      stop();
      setOpen(false);
      onTaken({ photo, token, until: asked + seconds * 1000 });
    } catch (problem) {
      setError(problem.code || problem.status ? problem.message : t("cameraNone"));
    }
    setBusy(false);
  }

  return (
    <div className="live-camera">
      <p>{t("photoLive")}</p>
      {error && <p className="field-error" role="alert">{error}</p>}
      {isOpen && (
        <>
          <video ref={video} onLoadedData={() => setPicture(true)} autoPlay playsInline muted aria-label={t("photoLive")} />
          <button type="button" className="button primary" disabled={busy || !hasPicture} onClick={take}><Camera size={20} aria-hidden="true" /> {t("takePhoto")}</button>
        </>
      )}
      {taken && (
        <>
          <img src={`data:image/jpeg;base64,${taken.photo}`} alt={binId} />
          <p><strong role="timer">{t("sendWithin", { x: clock(left) })}</strong></p>
        </>
      )}
      {!isOpen && (
        <button type="button" className={taken ? "button" : "button primary"} disabled={busy || disabled} onClick={openCamera}>
          {taken ? <RotateCcw size={20} aria-hidden="true" /> : <Camera size={20} aria-hidden="true" />} {t(taken ? "retakePhoto" : "openCamera")}
        </button>
      )}
    </div>
  );
}
