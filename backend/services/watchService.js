// What the backend does by itself every few seconds. server.js starts it; tests call tick().
import { reportForChecks, runChecks } from "./verificationService.js";

const jobs = [reportForChecks, runChecks];

export function tick() {
  for (const job of jobs) {
    try {
      job();
    } catch (error) {
      console.error(`${job.name} failed:`, error); // the other jobs still run, and this one is tried again
    }
  }
}
