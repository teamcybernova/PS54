// Reports from citizens: a QR code on each dustbin opens a page that needs no login. A report needs a photo
// that was just taken and a phone that is at the dustbin. The place is compared once and not saved; only the
// distance is. A browser that somebody has changed can still lie about both, so the handler always decides.
import { createHash, randomBytes, randomInt } from "node:crypto";
import { db, inTransaction } from "../database/db.js";
import {
  REPORT_GPS_EXTRA_M, REPORT_GPS_MAX_M, REPORT_REPEAT_MINUTES, REPORT_TOKEN_SECONDS, REPORT_TRIES, REPORTS_PER_BIN, REPORTS_PER_PERSON,
} from "../config.js";
import { distanceKm } from "../../frontend/src/services/collectionOrder.js";
import { AppError } from "../middleware/errorHandler.js";
import { getBin, updateBin } from "./binService.js";
import { logDecision } from "./decisionLog.js";
import { isFree, withinLimit } from "./limitService.js";
import { lastLevel } from "./readingService.js";
import { savePhoto } from "./photoService.js";
import { getSetting } from "./settingsService.js";
import { tellHandlers } from "./smsService.js";

export const REPORT_KINDS = ["overflow", "damage"];
const now = () => new Date().toISOString();
const hash = (token) => createHash("sha256").update(String(token)).digest("hex");
const tooMany = () => { throw new AppError(429, "Too many reports. Please try again later.", undefined, "tooManyReports"); };
// The details are sent with the error, so that the website can show the number.
const refuse = (status, code, message, details) => { throw Object.assign(new AppError(status, message, undefined, code), { details }); };

// The page asks for a token when a photo is taken. It works once, for this dustbin, for two minutes.
export function startReport(address, id) {
  if (!withinLimit(`report token ${address}`, REPORT_TRIES, 15)) tooMany();
  const bin = getBin(id);
  const token = randomBytes(24).toString("base64url");
  db.prepare("DELETE FROM reportTokens WHERE expiresAt <= ?").run(now());
  db.prepare("INSERT INTO reportTokens (hash, binId, expiresAt) VALUES (?, ?, ?)").run(hash(token), bin.id, new Date(Date.now() + REPORT_TOKEN_SECONDS * 1000).toISOString());
  return { token, seconds: REPORT_TOKEN_SECONDS };
}

// Is the phone at the dustbin? Returns the distance in metres. GPS is never exact, so its own error is
// added, up to a limit.
function checkPlace(bin, { latitude, longitude, accuracy }) {
  const isNumber = (value, max) => typeof value === "number" && Math.abs(value) <= max;
  if (!isNumber(latitude, 90) || !isNumber(longitude, 180) || !isNumber(accuracy, Infinity) || accuracy < 0) refuse(400, "needsGps", "A report needs the location.");
  if (accuracy > REPORT_GPS_MAX_M) refuse(400, "gpsWeak", "GPS is not exact enough. Try again.", { metres: Math.round(accuracy) });
  const metres = distanceKm(bin, { latitude, longitude }) * 1000;
  if (metres > getSetting("reportMetres") + Math.min(accuracy, REPORT_GPS_EXTRA_M)) refuse(403, "tooFar", "You are too far from this dustbin.", { metres: Math.ceil(metres) });
  return Math.round(metres);
}

function newTicket() {
  const ticket = String(randomInt(1e9, 1e10)); // ten digits that nobody can guess
  return db.prepare("SELECT 1 FROM reportTickets WHERE ticket = ?").get(ticket) ? newTicket() : ticket;
}

// website is a box that people cannot see. Only robots fill it in. Returns the number for following the report.
export function reportBin(address, id, { kind, photo, token, website, ...place }) {
  if (!withinLimit(`report try ${address}`, REPORT_TRIES, 15)) tooMany();
  const bin = getBin(id);
  if (!REPORT_KINDS.includes(kind)) throw new AppError(400, `kind must be one of: ${REPORT_KINDS.join(", ")}.`);
  if (website) return { ticket: newTicket() };
  if (!photo) refuse(400, "needsPhoto", "A report needs a live photo.");
  const distanceM = checkPlace(bin, place);

  const same = `report ${address} ${bin.id} ${kind}`;
  if (!isFree(same, 1)) refuse(429, "repeatReport", "This was already reported from here a short time ago.");
  if (!isFree(`report ${address}`, REPORTS_PER_PERSON) || !isFree(`report on ${bin.id}`, REPORTS_PER_BIN)) tooMany();

  const ticket = inTransaction(() => {
    // Deleting the token uses it up. When something below fails, it comes back with the rest.
    const { changes } = db.prepare("DELETE FROM reportTokens WHERE hash = ? AND binId = ? AND expiresAt > ?").run(hash(token), bin.id, now());
    if (changes === 0) refuse(403, "photoExpired", "The photo is too old. Take a new one.");

    // Several people report the same thing: one entry that counts them.
    const photoId = savePhoto(photo);
    const reading = lastLevel(bin.id); // what the sensor says now, for the handler to compare
    const link = [reading?.number ?? null, reading?.level ?? null, reading?.at ?? null];
    let number = db.prepare("SELECT number FROM citizenReports WHERE binId = ? AND kind = ? AND decision IS NULL").get(bin.id, kind)?.number;
    if (number) {
      // Compared with a new reading, the handler has to answer again.
      db.prepare(
        `UPDATE citizenReports SET count = count + 1, lastAt = ?, photoId = COALESCE(photoId, ?), readingAnswer = CASE WHEN readingNumber IS ? THEN readingAnswer END,
           readingNumber = ?, readingLevel = ?, readingAt = ? WHERE number = ?`
      ).run(now(), photoId, link[0], ...link, number);
    } else {
      number = db.prepare("INSERT INTO citizenReports (binId, kind, photoId, createdAt, lastAt, readingNumber, readingLevel, readingAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
        .run(bin.id, kind, photoId, now(), now(), ...link).lastInsertRowid;
    }
    const made = newTicket();
    db.prepare("INSERT INTO reportTickets (ticket, reportNumber, photoId, distanceM, createdAt) VALUES (?, ?, ?, ?, ?)").run(made, number, photoId, distanceM, now());
    if (kind === "overflow") tellHandlers(bin, "reported by a citizen");
    return made;
  });
  // Only a report that was saved counts.
  withinLimit(same, 1, REPORT_REPEAT_MINUTES);
  withinLimit(`report ${address}`, REPORTS_PER_PERSON, 15);
  withinLimit(`report on ${bin.id}`, REPORTS_PER_BIN, 60);
  return { ticket };
}

// What a citizen may know about a report: nothing about people, photos or reasons.
export function trackReport(address, ticket) {
  if (!withinLimit(`ticket ${address}`, REPORT_TRIES, 15)) throw new AppError(429, "Too many requests. Please try again later.", undefined, "tooManyReports");
  const found = db.prepare(
    `SELECT reportTickets.createdAt, kind, binId, location, decision, decidedAt, reviewAt,
       EXISTS (SELECT 1 FROM collections WHERE collections.binId = citizenReports.binId AND collectedAt >= decidedAt) AS isCollected
     FROM reportTickets JOIN citizenReports ON citizenReports.number = reportNumber JOIN bins ON bins.id = citizenReports.binId WHERE ticket = ?`
  ).get(String(ticket));
  if (!found) refuse(404, "ticketMissing", "There is no report with this number.");
  const { createdAt, kind, binId, location, decision, reviewAt, isCollected } = found;
  // A driver was sent: it is resolved when the dustbin was collected.
  const status = decision === "rejected" ? "rejected" : decision === "done" || (decision === "collect" && isCollected) ? "resolved" : decision || reviewAt ? "inReview" : "received";
  return { status, kind, binId, location, createdAt };
}

export function getReports() {
  const tickets = Object.groupBy(
    db.prepare("SELECT reportNumber, reportTickets.photoId, distanceM, reportTickets.createdAt AS at FROM reportTickets JOIN citizenReports ON number = reportNumber WHERE decision IS NULL ORDER BY at").all(),
    (row) => row.reportNumber
  );
  return db.prepare(
    `SELECT citizenReports.*, bins.location, bins.fillPercentage, bins.status FROM citizenReports JOIN bins ON bins.id = binId
     WHERE decision IS NULL ORDER BY number LIMIT 100`
  ).all().map((report) => ({ ...report, photos: (tickets[report.number] ?? []).map(({ photoId, distanceM, at }) => ({ photoId, distanceM, at })) }));
}

// "review": somebody is looking at it, and it stays open. "collect": the drivers must go there.
// "done": nothing more to do. "rejected": the report is wrong.
export function decideReport(number, decision, actor) {
  if (!["review", "collect", "done", "rejected"].includes(decision)) throw new AppError(400, "decision must be review, collect, done or rejected.");
  inTransaction(() => {
    const report = db.prepare("SELECT * FROM citizenReports WHERE number = ? AND decision IS NULL").get(Number(number) || 0);
    if (!report || (decision === "review" && report.reviewAt)) throw new AppError(409, "This was already decided.", undefined, "alreadyDecided");
    if (decision === "review") db.prepare("UPDATE citizenReports SET reviewAt = ? WHERE number = ?").run(now(), report.number);
    else db.prepare("UPDATE citizenReports SET decision = ?, decidedBy = ?, decidedAt = ? WHERE number = ?").run(decision, actor, now(), report.number);
    logDecision({ binId: report.binId, result: `report-${decision}`, reason: `citizen-${report.kind}`, actor });
    const { status } = getBin(report.binId);
    if (decision === "collect" && ["Pending", "Collected"].includes(status)) updateBin(report.binId, { status: "Collection Required" });
  });
}
