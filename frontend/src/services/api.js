// Every call to the backend is in this file.
import { ft } from "../fleet/text.js";
import { t } from "../i18n/index.js";

// The backend sends a short code with these errors, so they can be shown in the user's language.
const IN_APP = ["wrongLogin", "tooManyTries", "loginNeeded", "notYourStop", "badUsername", "badPassword", "usernameUsed", "undoTooLate",
  "realSensor", "badDistances", "beingChecked", "alreadyDecided",
  "loadLimit", "stopLimit", "shiftLimit", "needsVolume", "badCompaction",
  "photoExpired", "needsPhoto", "needsGps", "gpsWeak", "tooFar", "repeatReport", "ticketMissing", // gpsWeak and tooFar come with metres
  "needsAccepts", "wrongType", "typeInUse", "needsChecklist", "checklistWaits", "checklistBlocks",
  "alreadyReported", "onHold", "notSent", "silent", "badPhoto",
  "badPhone", "tooManyReports", "needsReason", "notInReview",
  "offDuty", "driverChecked", "chooseOnline", "pickDrivers", "planChanged", "nobodyCanTake"];
const IN_FLEET = ["needsPlate", "plateUsed", "needsName", "needsPlace", "needsTruck", "needsDriver", "truckUsed", "onDuty"];
const errorText = ({ error, code, metres }) => (code === "badMinutes" ? t("sensorNote") : code === "badSetting" ? t("checkValue") : IN_APP.includes(code) ? t(code, { x: metres }) : IN_FLEET.includes(code) ? ft(code) : error);

let loginEnded = () => {};
export const onLoginEnded = (action) => { loginEnded = action; };

const offlineError = () => Object.assign(new Error(t("offline")), { code: "offline" });

async function request(path, method = "GET", body) {
  let response;
  try {
    response = await fetch("/api" + path, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw offlineError();
  }

  const data = await response.json().catch(() => null);
  if (!data) throw offlineError(); // Vite answers without JSON when the backend is off
  if (!response.ok) {
    const error = new Error(errorText(data));
    error.fields = data.fields; // messages for individual form fields
    error.code = data.code;
    error.status = response.status;
    error.distanceM = data.distanceM; // only with "farAway"
    if (data.code === "loginNeeded") loginEnded();
    throw error;
  }
  return data;
}

// For the page of a QR code, without a login.
export const getPublicBin = (id) => request(`/public/bins/${encodeURIComponent(id)}`);
export const startReport = (id) => request(`/public/bins/${encodeURIComponent(id)}/token`, "POST"); // for one photo
export const sendReport = (id, report) => request(`/public/bins/${encodeURIComponent(id)}/reports`, "POST", report);
export const trackReport = (ticket) => request(`/public/tickets/${encodeURIComponent(ticket)}`);

export const getMe = () => request("/auth/me");
export const login = (details) => request("/auth/login", "POST", details);
export const logout = () => request("/auth/logout", "POST");

// Everything that the pages of each role show.
export async function loadForHandler() {
  const [bins, stats, settings, collections, fleet, reviews] = await Promise.all([
    getBins(), getStats(), getSettings(), getCollections(), request("/fleet"), request("/reviews"),
  ]);
  return { bins, stats, settings, collections, fleet, reviews, msToNextUpdate: settings.msToNextUpdate };
}
export const loadForDriver = () => request("/my/route");

export const getBins = () => request("/bins");
export const getStats = () => request("/dashboard/stats");
export const getSettings = () => request("/settings");
export const getCollections = () => request("/collections");

export const addBin = (bin) => request("/bins", "POST", bin);
export const editBin = (id, changes) => request(`/bins/${id}`, "PUT", changes);
export const deleteBin = (id) => request(`/bins/${id}`, "DELETE");
export const setFill = (id, fillPercentage) => request(`/bins/${id}/fill`, "PATCH", { fillPercentage });
export const setStatus = (id, status) => request(`/bins/${id}/status`, "PATCH", { status });

export const simulateEmptying = (id, level) => request(`/bins/${id}/simulate-empty`, "POST", { level });
export const decideReview = (number, approve, reason) => request(`/reviews/${number}`, "POST", { approve, reason });

export const decideProblem = (number, decision) => request(`/problems/${number}`, "POST", { decision });
export const getUrgentAlerts = () => request("/alerts/urgent"); // { numbers }, newest first
export const markAlertSeen = (number) => request(`/alerts/${number}/seen`, "POST");
// kind: "citizen-reports" or "problems". isRight: whether the reading of that moment was right.
export const answerReading = (kind, number, isRight) => request(`/${kind}/${number}/reading`, "POST", { isRight });
export const decideFlag = (number, decision) => request(`/sensor-flags/${number}`, "POST", { decision });
export const decideReport = (number, decision) => request(`/citizen-reports/${number}`, "POST", { decision });
export const getReports = (days, date) => request(`/reports?days=${days}${date && `&date=${date}`}`);
export const getImpact = (days) => request(`/impact?days=${days}`);
export const getHotspots = (days) => request(`/hotspots?days=${days}`);
export const getChecklists = () => request("/checklists");
export const decideChecklist = (number, approve, reason) => request(`/checklists/${number}`, "POST", { approve, reason });
// filters: { from, to, truck, driver, type, site, state }, empty ones are left out
export const getUnloads = (filters) => request(`/unloads?${new URLSearchParams(Object.entries(filters).filter(([, value]) => value))}`);
export const getDemo = () => request("/demo");
export const getSms = () => request("/sms");
export const endHold = (id) => request(`/bins/${id}/end-hold`, "POST");
export const photoAddress = (number) => `/api/photos/${number}`;

export const getRoad = (points) => request("/roads", "POST", { points });

export const getReadings = (id) => request(`/bins/${id}/readings`);
export const saveSensor = (id, distances) => request(`/bins/${id}/sensor`, "PUT", distances); // the answer has the key only the first time
export const newSensorKey = (id) => request(`/bins/${id}/sensor/key`, "POST");
export const removeSensor = (id) => request(`/bins/${id}/sensor`, "DELETE");

export const addTruck = (truck) => request("/fleet/trucks", "POST", truck);
export const editTruck = (id, changes) => request(`/fleet/trucks/${id}`, "PUT", changes);
export const deleteTruck = (id) => request(`/fleet/trucks/${id}`, "DELETE");
export const addDriver = (driver) => request("/fleet/drivers", "POST", driver);
export const editDriver = (id, changes) => request(`/fleet/drivers/${id}`, "PUT", changes);
export const deleteDriver = (id) => request(`/fleet/drivers/${id}`, "DELETE");
export const setDuty = (id, isOnline) => request(`/fleet/drivers/${id}/duty`, "PUT", { isOnline });
export const releaseStop = (binId) => request(`/fleet/stops/${binId}/release`, "POST");
export const releaseAllStops = (driverId) => request(`/fleet/drivers/${driverId}/release`, "POST");
export const previewHandover = (driverId, driverIds) => request(`/fleet/drivers/${driverId}/handover/plan`, "POST", { driverIds });
// options: { driverIds, reason, plan: { binId: driverId }, alert: its number, if there is one }
export const handOver = (driverId, options) => request(`/fleet/drivers/${driverId}/handover`, "POST", options);
export const moveStop = (binId, driverId) => request(`/fleet/stops/${binId}`, "PUT", { driverId });
export const confirmUnloaded = (truckId) => request(`/fleet/trucks/${truckId}/unloaded`, "POST");
export const startNewShift = (driverId) => request(`/fleet/drivers/${driverId}/new-shift`, "POST");
export const markChecked = (number) => request(`/fleet/checks/${number}`, "POST");
export const resetFleet = () => request("/fleet/reset", "POST");

// For the driver's own screen. position can be null.
export const sendChecklist = (answers) => request("/my/checklist", "POST", answers); // { items, note }
export const setMyDuty = (isOnline, position, why) => request("/my/duty", "PUT", { isOnline, ...position, ...why }); // why: { type, note } when going off
export const saveMyPosition = (position) => request("/my/position", "PUT", position);
export const collectStop = (id, details) => request(`/my/stops/${id}/collect`, "POST", details); // GPS position, confirmed, actionId, at
export const reportProblem = (id, details) => request(`/my/stops/${id}/problem`, "POST", details);
export const unload = (details) => request("/my/unload", "POST", details);
export const cantContinue = (details) => request("/my/cant-continue", "POST", details);
export const closeMyMessage = (number) => request(`/my/messages/${number}/seen`, "POST");
export const undoCollect = (id) => request(`/my/stops/${id}/undo`, "POST");

export const saveLocation = (deviceId, place) => request(`/locations/${deviceId}`, "PUT", place);
export const deleteLocation = (deviceId) => request(`/locations/${deviceId}`, "DELETE");

export const saveSettings = (settings) => request("/settings", "PUT", settings);
export const simulate = () => request("/simulate", "POST");
export const resetData = () => request("/reset", "POST");
