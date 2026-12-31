// A short alarm for an urgent alert. A browser allows sound only after the first click or key on the page.
const TONES = [880, 660, 880, 660]; // Hz
const TONE_SECONDS = 0.22;

let audio;
const wake = () => {
  if (!window.AudioContext) return;
  audio ??= new AudioContext();
  audio.resume().catch(() => {});
};
for (const name of ["pointerdown", "keydown"]) window.addEventListener(name, wake, { once: true });

export async function playAlarm() {
  wake();
  if (!audio) return;
  await new Promise((done) => setTimeout(done, 200)); // it may need a moment to start
  if (audio.state !== "running") return; // not allowed: no late alarm at the next click
  TONES.forEach((frequency, index) => {
    const start = audio.currentTime + index * TONE_SECONDS;
    const tone = audio.createOscillator();
    const volume = audio.createGain();
    tone.frequency.value = frequency;
    volume.gain.setValueAtTime(0.25, start);
    volume.gain.exponentialRampToValueAtTime(0.001, start + TONE_SECONDS); // fades out, so it does not click
    tone.connect(volume).connect(audio.destination);
    tone.start(start);
    tone.stop(start + TONE_SECONDS);
  });
}
