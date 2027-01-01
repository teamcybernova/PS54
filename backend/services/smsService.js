// SMS for drivers (new stops) and handlers (overflow, driver away). A message is first saved, together with the
// change that caused it, and sent a few seconds later. smsSent has one row per dustbin, person and
// collection, so nobody gets the same news twice.
import { db, inTransaction } from "../database/db.js";
import { OVERFLOW_AT, SMS, SMS_MAX_TRIES } from "../config.js";
import { HELD } from "./flagService.js";
import { createLog } from "./sms/log.js";
import { createTwilio } from "./sms/twilio.js";
import { getSetting } from "./settingsService.js";

const PROVIDERS = {
  log: createLog,
  twilio: () => {
    const { sid, token, from } = SMS.twilio;
    if (sid && token && from) return createTwilio({ sid, token, from });
    console.error("SMS: TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN or TWILIO_FROM is missing in backend/.env. Using the test mode.");
    return createLog();
  },
};
const chosen = (PROVIDERS[SMS.provider] ?? PROVIDERS.log)();

const now = () => new Date().toISOString();
const MAX_NAMES = 8; // dustbins with their names in one message

// The number of the last collection. After the next one, the same dustbin is news again.
const roundOf = (binId) => db.prepare("SELECT COALESCE(MAX(number), 0) AS round FROM collections WHERE binId = ?").get(binId).round;
const isNew = (key) => db.prepare("INSERT OR IGNORE INTO smsSent (key, at) VALUES (?, ?)").run(key, now()).changes === 1;
const add = (phone, text) => db.prepare("INSERT INTO smsMessages (phone, text, status, createdAt) VALUES (?, ?, 'waiting', ?)").run(phone, text, now());

export function tellDriver(driverId, binIds) {
  const { phone } = db.prepare("SELECT phone FROM drivers WHERE id = ?").get(driverId);
  if (!phone) return;
  const fresh = binIds.filter((id) => isNew(`stop:${driverId}:${id}:${roundOf(id)}`)).sort();
  if (fresh.length === 0) return;
  const names = fresh.slice(0, MAX_NAMES).map((id) => `${id} ${db.prepare("SELECT location FROM bins WHERE id = ?").get(id).location}`);
  const more = fresh.length > MAX_NAMES ? ` and ${fresh.length - MAX_NAMES} more` : "";
  add(phone, `CivicLoop: new stops: ${names.join(", ")}${more}.`);
}

export const phonesIn = (text) => text.split(",").map((phone) => phone.replace(/[\s-]/g, "")).filter(Boolean);

// source: what the message says about how it was noticed.
export function tellHandlers(bin, source) {
  for (const phone of phonesIn(getSetting("handlerPhones"))) {
    if (isNew(`overflow:${phone}:${bin.id}:${roundOf(bin.id)}`)) add(phone, `CivicLoop: overflow at ${bin.id}, ${bin.location} (${source}).`);
  }
}

// A driver is away. awayService.js calls this once for each incident.
const CAUSES = { offDuty: "off duty", connectionLost: "connection lost", fuel: "no fuel", shiftEnded: "shift ended" };
export function tellHandlersAway({ name, phone }, pending, { cause, type, note }) {
  const what = pending > 0
    ? `${name} is offline with ${pending} ${pending === 1 ? "bin" : "bins"} pending. Please assign a driver as early as possible.`
    : `${name} cannot continue.`;
  for (const handler of phonesIn(getSetting("handlerPhones"))) {
    add(handler, `CivicLoop: ${what} Reason: ${note ?? CAUSES[type ?? cause] ?? type}. ${phone ? `Call ${phone}.` : "No phone number saved."}`);
  }
}

// A driver found something wrong with the truck before the shift.
export function tellHandlersChecklist({ name }, { plate }, parts) {
  const what = parts.length > 0 ? `reported a problem with truck ${plate}: ${parts.join(", ")}` : `says that truck ${plate} is OK again`;
  for (const handler of phonesIn(getSetting("handlerPhones"))) add(handler, `CivicLoop: ${name} ${what}. Please approve or reject the shift checklist.`);
}

// Called by the clock. Not about a level that is Suspect, or that was not high for long enough yet.
export function noticeOverflow() {
  if (!getSetting("handlerPhones")) return;
  const bins = db.prepare(`SELECT * FROM bins WHERE fillPercentage >= ? AND (status = 'Collection Required' OR status = 'Pending' AND fullSince IS NULL) AND id NOT IN ${HELD}`).all(OVERFLOW_AT);
  inTransaction(() => bins.forEach((bin) => tellHandlers(bin, `${bin.fillPercentage}% full`)));
}

export async function sendWaitingSms(provider = chosen) {
  const waiting = db.prepare("SELECT * FROM smsMessages WHERE status = 'waiting' ORDER BY number LIMIT 20").all();
  for (const { number, phone, text, tries } of waiting) {
    // Marked before it is sent. If the backend stops in between, it is not sent again.
    const mine = db.prepare("UPDATE smsMessages SET status = 'sending', tries = tries + 1 WHERE number = ? AND status = 'waiting'").run(number);
    if (mine.changes === 0) continue; // another round has it
    const finish = (status, error = null) => db.prepare("UPDATE smsMessages SET status = ?, error = ?, sentAt = ? WHERE number = ?").run(status, error, now(), number);
    try {
      await provider.send(phone, text);
      finish(provider.isTest ? "logged" : "sent");
    } catch (error) {
      finish(error.canRetry && tries + 1 < SMS_MAX_TRIES ? "waiting" : "failed", error.message);
    }
  }
}

// After a restart nobody knows whether these were sent.
export const closeUnclearSms = () => db.exec("UPDATE smsMessages SET status = 'failed', error = 'The backend stopped while sending.' WHERE status = 'sending'");

export const getSms = () => ({
  provider: chosen.name, isTest: chosen.isTest,
  messages: db.prepare("SELECT number, phone, text, status, error, createdAt FROM smsMessages ORDER BY number DESC LIMIT 10").all(),
});

export function removeOldSms() {
  const limit = new Date(Date.now() - 90 * 86_400_000).toISOString();
  db.prepare("DELETE FROM smsMessages WHERE createdAt < ?").run(limit);
  db.prepare("DELETE FROM smsSent WHERE at < ?").run(limit);
}
