// The place of this phone, asked once. GPS often starts inexact and gets better within seconds, so this waits
// for a good position and takes the best one when the time is over.
const GOOD_METRES = 15;
const WAIT_MS = 12_000;

export function locate() {
  return new Promise((resolve, reject) => {
    if (!window.isSecureContext || !navigator.geolocation) return reject(new Error("insecure"));
    let best = null;
    let watch = null;
    const finish = (error) => {
      clearTimeout(timer);
      navigator.geolocation.clearWatch(watch);
      if (best) resolve(best); else reject(error ?? new Error("none"));
    };
    const timer = setTimeout(finish, WAIT_MS);
    watch = navigator.geolocation.watchPosition(
      ({ coords: { latitude, longitude, accuracy } }) => {
        if (!best || accuracy < best.accuracy) best = { latitude, longitude, accuracy };
        if (accuracy <= GOOD_METRES) finish();
      },
      (error) => { if (error.code === error.PERMISSION_DENIED) finish(error); },
      { enableHighAccuracy: true, maximumAge: 0, timeout: WAIT_MS }
    );
  });
}
