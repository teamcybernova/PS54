import { placeIn } from "./places.js";

// All the words on the website. Each file in ./locales has one text per line,
// in the same order as KEYS. To fix a translation, edit that line.
const files = import.meta.glob("./locales/*.txt", { query: "?raw", import: "default", eager: true });

const KEYS = `app dashboard dustbins analytics routeMap simulatedNote reset resetAsk resetText resetDone
loading outOfDate tryAgain noPage goDashboard nextRefresh autoNote needCollection highPriority mediumPriority
lowPriority totalBins locations high medium low pending required collected fullestFirst
upTo aboveTo above noBins waiting noneWaiting markCollected addBin searchBins
showing showAll driver depot gps atBin locating sortedFill sortedPriority noMatch
clearFilters id location fillLevel priority distance status lastUpdated actions view
edit delete km deleteAsk deleteText deletedToast allBins missingBin latitude longitude
changeStatus statusToast editBin idField startFill collectionStatus setAuto formNote cancel
save savedToast checkValue liveNote fillEach noneToShow byPriority byStatus collections averageNow
recorded averageCollected noneYet noHistory bin collectedAt routeInfo noRoute startPoint toVisit
stops dismiss gpsFailed offline welcome username chooseLanguage search
noLanguage continue enterLogin hello changeLanguage
loginType roleDriver roleHandler password logIn logOut wrongLogin tooManyTries loginNeeded
dutyOn dutyOff myStops noStopsOn noStopsOff needTruck gpsOn gpsOff farTitle farText notYourStop
passwordHint badUsername badPassword usernameUsed noLogin deleteItem deleteDriverText trucks wentOffline
moveStop anyDriver releaseAll releaseAllText toCheck checked
settings sensorInterval sensorNote simulateNow simulateDone resetNote
manage reassign createLogin driversOnline assignedStops waitingBins collectedToday navigate nextStop laterStops undo undone
undoTooLate progressText turnOnGps gpsBlocked gpsInsecure gpsUnavailable allDone releaseOneText truck stop nothingYet
sensor sensorSimulated sensorReal sensorOnline sensorOffline sensorFaulty sensorWaiting lastReading emptyCm fullCm connectSensor badDistances
deviceKey keyOnce newKey newKeyText removeSensor removeSensorText copy copied history ignoredReadings noReadings realNote realSensor
verifying partly checkingToast beingChecked checkingTitle checkWaiting checkHandler rejectedNote rejectedByHandler reviews nothingToDecide
approve reject reasonNoGps reasonFar reasonSmallDrop reasonTimeout reasonOffline reasonStillFull reasonPartly levelBefore levelNow readingsSoFar
checksToDecide runningChecks simulateEmptying emptiedToast decisionLog logEmpty time driverName result decidedBy
resVerified resRejected resApproved resReleased resCancelled resReview alreadyDecided
checkRules checkRulesNote verifiedMax partlyMax minDrop gpsMetres verifyMinutes
minutes roadNote straightNote fullAt fullNow notEnoughData about
truckType type_auto type_mini type_tipper type_compactor type_other volume compaction compactionNote needsVolume badCompaction litres binSize
loadOf loadParts maxStops shiftMinutes shiftLine tripPlan loadLimit stopLimit shiftLimit
whyNoDriver whyNextTrip whyTooBig whyStops whyShift whyReleased whyVolume whyPlace whyPlanned
confirmUnloaded unloadedToast unloadAsked newShift resUnloaded
myLoad goToDepot nextTripStops unloaded unloadDone unloadWaits planRules planRulesNote topUpKm stopMinutes
cantCollect problem_blocked problem_damaged problem_truckFull problem_breakdown photo badPhoto problemNote sendReport reportedToast reportedTitle alreadyReported
do_keep do_release do_hold do_full do_releaseAll onHold endHold silent whySilent overdue
pendingToast pendingTitle pendingLine syncedToast
alerts seen alert_lateCollect alert_lateProblem resHandover reasonOffDuty reasonSilent
overdueMinutes
reportBin whatIsWrong report_overflow report_damage reportThanks reportPrivacy tooManyReports citizenReports reportedTimes do_collect do_done
qrCodes print qrNote qrLocal publicUrl reports savings estimate period lastDays dynamicRoutes fixedRoute saved fuel cost
savingsNote savingsRoad savingsStraight daySummary dayCollected dayPartial dayRejected dayMissed missedNote fuelTitle kmPerLitre fuelPrice
phoneSms badPhone handlerPhones smsTest smsNote smsTestNote smsWaiting smsSentOk smsLogged smsFailed
reason reasonNote needsReason notInReview statusNote openInMaps legOf previousLeg nextLeg routeUpdated mapsNote
offDuty driverChecked alert_offDutyCollect
handOver handoverOf whoGets staysWith whyReported assignNow offDutyAfter nobodyCanTake planChanged handedOver note_handoverIn note_handoverOut chooseOnline
cantContinue cantContinueText stop_accident stop_health stop_other tellHandler toldHandler notToldYet alert_cantContinue callDriver noPhone liveMap lastSeen waitingHigh
awayMessage connectionLost driverOffline nearestStop freeSpace pickDrivers
stop_fuel stop_shiftEnded offDutyWhy offDutyNote autoAssignIn autoAssignNow autoAssignLeft autoAssigned before after loadSum loadShare
suspect flag_fast flag_cleaning fastTimes fullAfter notSent flagRight flagWrong flagCleaned readingThen notYetFull demoJump flagNormal flagConfirmed sensorFlags sensorRules sensorRulesNote suspectJump suspectReadings fullMinutes cleanMinutes fastFactor fastMinutes fastMinRise
impact today co2 kg co2PerLitre impactLimited todayNote calculation calcDriven distancePerDay overflows overflowNote simulatedData
voice voiceOn voiceOff voiceRepeat voiceText voiceNone
hotspots topAreas fillRate slower faster hotNote hotPart suggestExtra suggestBigger suggestKeep whyExtra whyBigger whyKeep hotSimulated
openCamera takePhoto retakePhoto photoLive sendWithin locationOnce findingGps cameraBlocked cameraNone cameraInsecure needsPhoto needsGps gpsWeak tooFar photoExpired repeatReport ticket ticketKeep trackReport showStatus ticketMissing ticket_received ticket_inReview ticket_resolved ticket_rejected startReview fromBin reportMetres reportRulesNote
checklist checklistText part_fuel part_tyres part_brakes part_lift partOk partBad partNote goOnDuty sendChecklist checklistFails checklistWaits checklistRejected checklistApproved checklistAlert needsChecklist checklistBlocks passed repaired noChecklists dutyUnchecked
wasteType waste_wet waste_dry waste_hazardous accepts needsAccepts wrongType typeInUse whyType whyTypeTrucks whyTypeNone allTypes
dumpLog site estimatedVolume confirmedBy notConfirmed confirmed fromDate toDate allTrucks allDrivers allSites dumpTotal dumpEmpty unknown
demo playDemo play pause demoAgain demoBanner demo_fill demo_assign demo_collect demo_verify demo_done`.split(/\s+/);

// In alphabetical order of the English name.
export const LANGUAGES = [
  ["as", "Assamese", "অসমীয়া"], ["bn", "Bengali", "বাংলা"], ["brx", "Bodo", "बर’"],
  ["doi", "Dogri", "डोगरी"], ["en", "English", "English"], ["gu", "Gujarati", "ગુજરાતી"],
  ["hi", "Hindi", "हिन्दी"], ["kn", "Kannada", "ಕನ್ನಡ"], ["ks", "Kashmiri", "کٲشُر"],
  ["kok", "Konkani", "कोंकणी"], ["mai", "Maithili", "मैथिली"], ["ml", "Malayalam", "മലയാളം"],
  ["mni", "Manipuri", "মৈতৈলোন্"], ["mr", "Marathi", "मराठी"], ["ne", "Nepali", "नेपाली"],
  ["or", "Odia", "ଓଡ଼ିଆ"], ["pa", "Punjabi", "ਪੰਜਾਬੀ"], ["sa", "Sanskrit", "संस्कृतम्"],
  ["sat", "Santali", "ᱥᱟᱱᱛᱟᱲᱤ"], ["sd", "Sindhi", "سنڌي"], ["ta", "Tamil", "தமிழ்"],
  ["te", "Telugu", "తెలుగు"], ["ur", "Urdu", "اردو"],
].sort((a, b) => a[1].localeCompare(b[1])).map(([code, name, native]) => ({ code, name, native }));

const RIGHT_TO_LEFT = ["ks", "sd", "ur"];

const tables = {};
for (const [path, text] of Object.entries(files)) {
  const lines = text.trim().split(/\r?\n/);
  tables[path.match(/([a-z]+)\.txt$/)[1]] = Object.fromEntries(KEYS.map((key, i) => [key, lines[i]]));
}

let language = "en";

export function setLanguage(code) {
  language = tables[code] ? code : "en";
  document.documentElement.lang = language;
  document.documentElement.dir = RIGHT_TO_LEFT.includes(language) ? "rtl" : "ltr";
  document.title = "CivicLoop";
}

// t("showing", { shown: 3, total: 15 }) fills in {shown} and {total}.
export function t(key, values = {}) {
  const text = tables[language]?.[key] ?? tables.en[key] ?? key;
  return text.replace(/\{(\w+)\}/g, (whole, name) => values[name] ?? whole);
}

// The words for the fixed values that the backend sends in English.
const VALUE_KEYS = { High: "high", Medium: "medium", Low: "low", Pending: "pending", "Collection Required": "required", Collected: "collected", Verifying: "verifying", "Partly collected": "partly" };
export const tv = (value) => t(VALUE_KEYS[value] ?? value);

// A dustbin's location in the chosen language.
export const tp = (place) => placeIn(language, place);

export function dateLocale() {
  const wanted = `${language}-IN`;
  const found = Intl.DateTimeFormat.supportedLocalesOf(wanted).length ? wanted : "en-IN";
  return `${found}-u-nu-latn`;
}
