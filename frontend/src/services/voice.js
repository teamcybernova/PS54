// Speaks the next stop with the browser's own speech synthesis. The page decides what is said and when:
// nothing is spoken before the driver has tapped the button, because browsers block sound until then.

const plain = (code) => code.replace("_", "-").toLowerCase(); // Android writes hi_IN

// A voice for this language: the Indian one first, then any other. null: the driver must read.
export function pickVoice(voices, language) {
  const own = voices.filter(({ lang }) => plain(lang).split("-")[0] === language);
  return own.find(({ lang }) => plain(lang) === `${language}-in`) ?? own[0] ?? null;
}

// Remembers whether the voice is on and which stop was spoken last, so the same stop is spoken once,
// however often its fill level changes. say(text) speaks.
export function createAnnouncer(say) {
  let isOn = false;
  let spoken = null;
  const announce = (stop) => {
    if (!isOn || !stop || stop.id === spoken) return;
    spoken = stop.id;
    say(stop.text);
  };
  return {
    // stop: { id, text }, or null while there is none. Called after every change on the screen.
    show(stop) {
      if (!stop) spoken = null;
      announce(stop);
    },
    turnOn(stop) { isOn = true; spoken = null; announce(stop); },
    turnOff() { isOn = false; },
    repeat(stop) { if (isOn && stop) { spoken = stop.id; say(stop.text); } },
  };
}

const speech = () => globalThis.speechSynthesis;
export const canSpeak = () => Boolean(speech() && globalThis.SpeechSynthesisUtterance);

// Some browsers load their voices a moment later. onChange gets the list each time it is known.
export function watchVoices(onChange) {
  if (!canSpeak()) return onChange([]), () => {};
  const update = () => onChange(speech().getVoices());
  update();
  speech().addEventListener?.("voiceschanged", update);
  return () => speech().removeEventListener?.("voiceschanged", update);
}

// onFail: the device could not speak it after all.
export function speak(text, voice, onFail) {
  speech().cancel(); // the stop before is old news
  const words = new SpeechSynthesisUtterance(text);
  words.voice = voice;
  words.lang = voice.lang.replace("_", "-");
  words.rate = 0.95;
  words.onerror = ({ error }) => { if (!["interrupted", "canceled"].includes(error)) onFail(); };
  speech().speak(words);
}
export const stopSpeaking = () => { if (canSpeak()) speech().cancel(); };
