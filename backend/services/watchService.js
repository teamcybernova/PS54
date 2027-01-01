// What the backend does by itself every few seconds. server.js starts it; tests call tick().
import { noticeAway } from "./awayService.js";
import { assignExpired } from "./handoverService.js";
import { noticeOverdue } from "./reportService.js";
import { noticeOverflow, sendWaitingSms } from "./smsService.js";
import { loadLegs } from "./roadService.js";
import { confirmFull } from "./sensorCheckService.js";
import { reportForChecks, runChecks } from "./verificationService.js";

const jobs = [reportForChecks, runChecks, confirmFull, noticeAway, assignExpired, noticeOverdue, noticeOverflow, () => sendWaitingSms(), loadLegs];

// A job may be async. If one fails, the others still run, and it is tried again next time.
export function tick() {
  for (const job of jobs) {
    const failed = (error) => console.error(`${job.name} failed:`, error);
    try {
      job()?.catch(failed);
    } catch (error) {
      failed(error);
    }
  }
}
