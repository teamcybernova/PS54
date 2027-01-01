// Speaks the next stop in the driver's language. Without a voice for it, the same words are shown.
import { useEffect, useRef, useState } from "react";
import { Repeat, Volume2, VolumeX } from "lucide-react";
import { createAnnouncer, pickVoice, speak, stopSpeaking, watchVoices } from "../services/voice.js";
import { t, tp } from "../i18n/index.js";

// bin: the next stop, or undefined. number: its place among all stops of the trip.
export default function VoiceGuide({ bin, number, language }) {
  const [isOn, setOn] = useState(false); // off after every start: browsers allow sound only after a tap
  const [voices, setVoices] = useState([]);
  const [failed, setFailed] = useState(false);
  const voice = pickVoice(voices, language);
  const latest = useRef(null);
  latest.current = voice;
  const guide = useRef(null);
  guide.current ??= createAnnouncer((text) => {
    setFailed(false);
    if (latest.current) speak(text, latest.current, () => setFailed(true));
  });

  const stop = bin ? { id: bin.id, text: t("voiceText", { n: number, place: tp(bin.location), x: Math.round(bin.fillPercentage) }) } : null;
  useEffect(() => watchVoices(setVoices), []);
  useEffect(() => guide.current.show(stop), [stop?.id]);
  // The voices came only after the tap.
  const hasVoice = Boolean(voice);
  useEffect(() => { if (isOn && hasVoice) guide.current.repeat(stop); }, [hasVoice]);
  useEffect(() => stopSpeaking, []);

  function toggle() {
    if (isOn) { guide.current.turnOff(); stopSpeaking(); }
    else guide.current.turnOn(stop);
    setOn(!isOn);
  }

  const Icon = isOn ? Volume2 : VolumeX;
  return (
    <section className="voice-guide" aria-label={t("voice")}>
      <div className="button-row">
        <button className="button" aria-pressed={isOn} onClick={toggle}><Icon size={20} aria-hidden="true" /> {t(isOn ? "voiceOff" : "voiceOn")}</button>
        {isOn && <button className="button" disabled={!stop || !voice} onClick={() => guide.current.repeat(stop)}><Repeat size={20} aria-hidden="true" /> {t("voiceRepeat")}</button>}
      </div>
      {isOn && (!voice || failed) && (
        <div role="status">
          <p className="muted">{t("voiceNone")}</p>
          {stop && <p className="voice-text">{stop.text}</p>}
        </div>
      )}
    </section>
  );
}
