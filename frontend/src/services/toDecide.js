import { awayAlerts } from "../fleet/fleet.js";

// How many things wait for a decision by the handler. Shown beside "To decide" in the menu.
// Drivers who are away have their own number beside "Fleet & Duty".
export function countToDecide({ reviews, fleet }) {
  if (!reviews) return 0;
  return reviews.verifications.filter((check) => check.state !== "waiting").length
    + reviews.problems.length + reviews.alerts.length - awayAlerts(reviews).length + reviews.reports.length + reviews.flags.length + reviews.checklists.length
    + fleet.trucks.filter((truck) => truck.unloadAskedAt).length;
}
