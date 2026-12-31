// How many things wait for a decision by the handler. Shown beside "To decide" in the menu.
export function countToDecide({ reviews, fleet }) {
  if (!reviews) return 0;
  return reviews.verifications.filter((check) => check.state !== "waiting").length
    + reviews.problems.length + reviews.alerts.length + reviews.reports.length
    + fleet.trucks.filter((truck) => truck.unloadAskedAt).length;
}
