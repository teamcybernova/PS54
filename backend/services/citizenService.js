// Reports from citizens: a QR code on each dustbin opens a page that needs no login.
import { db, inTransaction } from "../database/db.js";
import { REPORTS_PER_BIN, REPORTS_PER_PERSON } from "../config.js";
import { AppError } from "../middleware/errorHandler.js";
import { getBin, updateBin } from "./binService.js";
import { logDecision } from "./decisionLog.js";
import { withinLimit } from "./limitService.js";
import { lastLevel } from "./readingService.js";
import { savePhoto } from "./photoService.js";
import { tellHandlers } from "./smsService.js";

export const REPORT_KINDS = ["overflow", "damage"];
const now = () => new Date().toISOString();

// website is a box that people cannot see. Only robots fill it in.
export function reportBin(address, id, { kind, photo, website }) {
  const tooMany = () => { throw new AppError(429, "Too many reports. Please try again later.", undefined, "tooManyReports"); };
  if (!withinLimit(`report ${address}`, REPORTS_PER_PERSON, 15)) tooMany();
  const bin = getBin(id);
  if (!REPORT_KINDS.includes(kind)) throw new AppError(400, `kind must be one of: ${REPORT_KINDS.join(", ")}.`);
  if (website) return;
  if (!withinLimit(`report on ${bin.id}`, REPORTS_PER_BIN, 60)) tooMany();

  inTransaction(() => {
    // Several people report the same thing: one entry that counts them.
    const reading = lastLevel(bin.id); // what the sensor says now, for the handler to compare
    const link = [reading?.number ?? null, reading?.level ?? null, reading?.at ?? null];
    const open = db.prepare("SELECT * FROM citizenReports WHERE binId = ? AND kind = ? AND decision IS NULL").get(bin.id, kind);
    if (open) {
      const photoId = open.photoId ?? savePhoto(photo);
      // Compared with a new reading, the handler has to answer again.
      db.prepare(
        `UPDATE citizenReports SET count = count + 1, lastAt = ?, photoId = ?, readingAnswer = CASE WHEN readingNumber IS ? THEN readingAnswer END,
           readingNumber = ?, readingLevel = ?, readingAt = ? WHERE number = ?`
      ).run(now(), photoId, link[0], ...link, open.number);
    } else {
      db.prepare("INSERT INTO citizenReports (binId, kind, photoId, createdAt, lastAt, readingNumber, readingLevel, readingAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
        .run(bin.id, kind, savePhoto(photo), now(), now(), ...link);
    }
    if (kind === "overflow") tellHandlers(bin, "reported by a citizen");
  });
}

export const getReports = () =>
  db.prepare(
    `SELECT citizenReports.*, bins.location, bins.fillPercentage, bins.status FROM citizenReports JOIN bins ON bins.id = binId
     WHERE decision IS NULL ORDER BY number LIMIT 100`
  ).all();

// "collect": the drivers must go there. "done": nothing more to do.
export function decideReport(number, decision, actor) {
  if (!["collect", "done"].includes(decision)) throw new AppError(400, "decision must be collect or done.");
  inTransaction(() => {
    const report = db.prepare("SELECT * FROM citizenReports WHERE number = ? AND decision IS NULL").get(Number(number) || 0);
    if (!report) throw new AppError(409, "This was already decided.", undefined, "alreadyDecided");
    db.prepare("UPDATE citizenReports SET decision = ?, decidedBy = ?, decidedAt = ? WHERE number = ?").run(decision, actor, now(), report.number);
    logDecision({ binId: report.binId, result: `report-${decision}`, reason: `citizen-${report.kind}`, actor });
    const { status } = getBin(report.binId);
    if (decision === "collect" && ["Pending", "Collected"].includes(status)) updateBin(report.binId, { status: "Collection Required" });
  });
}
