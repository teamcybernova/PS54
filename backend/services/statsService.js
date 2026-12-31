import { db } from "../database/db.js";

export function getDashboardStats() {
  return db
    .prepare(
      `SELECT COUNT(*)                                             AS totalBins,
              COUNT(CASE WHEN priority = 'High'   THEN 1 END)      AS highPriority,
              COUNT(CASE WHEN priority = 'Medium' THEN 1 END)      AS mediumPriority,
              COUNT(CASE WHEN priority = 'Low'    THEN 1 END)      AS lowPriority,
              COUNT(CASE WHEN status = 'Collection Required' THEN 1 END) AS collectionRequired,
              COUNT(DISTINCT LOWER(location))                      AS totalLocations,
              COALESCE(ROUND(AVG(fillPercentage), 1), 0)           AS averageFill
       FROM bins`
    )
    .get();
}

export function getCollectionHistory() {
  const midnight = new Date();
  midnight.setHours(0, 0, 0, 0);
  const totals = db
    .prepare(
      `SELECT COUNT(*) AS totalCollections,
              ROUND(AVG(fillPercentage), 1) AS averageFillAtCollection,
              COUNT(CASE WHEN collectedAt >= ? THEN 1 END) AS collectedToday
       FROM collections`
    )
    .get(midnight.toISOString());
  const recent = db
    .prepare(
      `SELECT binId, location, fillPercentage, collectedAt
       FROM collections ORDER BY number DESC LIMIT 10`
    )
    .all();
  return { ...totals, recent };
}
