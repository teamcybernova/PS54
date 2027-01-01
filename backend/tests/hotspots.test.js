// Fastest filling areas, from the saved readings.
import { test, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { db, loginAs, send, stop, PASSWORD } from "./helpers.js";
import { suggest } from "../services/hotspotService.js";

after(stop);
const boss = await loginAs("boss", "handler");
await boss("PUT", "/fleet/drivers/D1", { username: "asha", password: PASSWORD });
const D1 = await loginAs("asha");
const hotspots = async (days = 7) => (await boss("GET", `/hotspots?days=${days}`)).data;
const area = async (name, days) => (await hotspots(days)).areas.find((item) => item.location === name);

// One reading per hour, the last one `endedHoursAgo` hours ago.
function history(binId, levels, { endedHoursAgo = 1, ignored = [] } = {}) {
  levels.forEach((level, i) => {
    const at = new Date(Date.now() - (levels.length - 1 - i + endedHoursAgo) * 3_600_000).toISOString();
    db.prepare("INSERT INTO readings (binId, level, source, accepted, reason, at) VALUES (?, ?, 'simulated', ?, ?, ?)")
      .run(binId, level, ignored.includes(i) ? 0 : 1, ignored.includes(i) ? "jump" : null, at);
  });
}
const rising = (perHour, steps, start = 0) => Array.from({ length: steps + 1 }, (_, i) => start + perHour * i);

beforeEach(async () => {
  await boss("POST", "/reset");
  db.exec("DELETE FROM readings");
});

test("only the handler sees them, for 7 or 30 days", async () => {
  assert.equal((await send("GET", "/hotspots")).code, 401);
  assert.equal((await D1("GET", "/hotspots")).code, 403);
  assert.equal((await boss("GET", "/hotspots?days=8")).code, 400);
});

test("the fastest area comes first, and areas without readings say so", async () => {
  history("B005", rising(2, 12)); history("B001", rising(6, 12));
  const { areas, isSimulated } = await hotspots();
  assert.deepEqual(areas.slice(0, 2).map(({ location, perHour }) => [location, perHour]), [["Byculla Station", 6], ["Dadar Station", 2]]);
  assert.equal(areas[2].perHour, null);
  assert.equal(areas[2].suggestion, null);
  assert.equal(isSimulated, true);
});

test("collections and suspect readings do not change the rate", async () => {
  const levels = [...rising(5, 10), 3, ...rising(5, 6, 8)]; // emptied in between
  history("B001", levels);
  assert.equal((await area("Byculla Station")).perHour, 5);
  db.exec("DELETE FROM readings");
  history("B001", [...rising(5, 6), 100, ...rising(5, 6, 35)], { ignored: [7] });
  assert.equal((await area("Byculla Station")).perHour, 5);
});

test("too few readings are not enough data", async () => {
  history("B001", rising(5, 9));
  assert.equal((await area("Byculla Station")).perHour, null);
  history("B005", rising(5, 10));
  assert.equal((await area("Dadar Station")).perHour, 5);
});

test("dustbins with the same location are one area, and older readings count only for 30 days", async () => {
  history("B003", rising(2, 12)); history("B015", rising(4, 12));
  const market = await area("Crawford Market");
  assert.deepEqual([market.binIds, market.perHour], [["B003", "B015"], 3]);
  db.exec("DELETE FROM readings");
  history("B001", rising(3, 12), { endedHoursAgo: 15 * 24 });
  assert.equal((await area("Byculla Station", 7)).perHour, null);
  assert.equal((await area("Byculla Station", 30)).perHour, 3);
});

test("suggestions: a dustbin should last a day", () => {
  assert.deepEqual([30, 24, 23, 12, 11.9, 1].map(suggest), ["keep", "keep", "bigger", "bigger", "extra", "extra"]);
});
