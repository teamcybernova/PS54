// Nobody assigns the dustbins of a driver who is away: after a countdown the backend does it. Also: all
// dustbins move, what each truck holds before and after, and why a driver went off duty.
import { test, after, beforeEach } from "node:test";
import assert from "node:assert/strict";

process.env.AUTO_ASSIGN_SECONDS = "0.3"; // 5 minutes for real
const { db, loginAs, stop, PASSWORD } = await import("./helpers.js");
const { tick } = await import("../services/watchService.js");

after(stop);
const boss = await loginAs("boss", "handler");
const drivers = {};
for (const id of ["D1", "D2", "D3"]) {
  await boss("PUT", `/fleet/drivers/${id}`, { username: `driver-${id}`, password: PASSWORD });
  drivers[id] = await loginAs(`driver-${id}`);
}
const { D1, D2, D3 } = drivers;
const FULL = ["B003", "B004", "B005", "B011", "B014"]; // 90, 78, 95, 82 and 88% of 240 litres: 1039.2
const on = (who) => who("PUT", "/my/duty", { isOnline: true });
const off = (who, why = { type: "fuel" }) => who("PUT", "/my/duty", { isOnline: false, ...why });
const fleet = async () => (await boss("GET", "/fleet")).data;
const stopsOf = async (id) => (await fleet()).routes[id].stops.toSorted();
const reviews = async () => (await boss("GET", "/reviews")).data;
const alerts = async (kind = "driverAway") => (await reviews()).alerts.filter((alert) => alert.kind === kind);
const logged = async (result) => (await reviews()).log.filter((row) => row.result === result);
const plan = async (driverIds) => (await boss("POST", "/fleet/drivers/D1/handover/plan", { driverIds })).data;
async function assign(driverIds) {
  const { moves } = await plan(driverIds);
  return boss("POST", "/fleet/drivers/D1/handover", { reason: "By phone", driverIds, plan: Object.fromEntries(moves.map((move) => [move.binId, move.driverId])) });
}
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const timeUp = async () => { await wait(350); tick(); };
const ago = (seconds) => new Date(Date.now() - seconds * 1000).toISOString();
const loseConnection = (id) => { db.prepare("UPDATE drivers SET heartbeatAt = ? WHERE id = ?").run(ago(61), id); tick(); };
const volume = (truckId, capacityL) => boss("PUT", `/fleet/trucks/${truckId}`, { capacityL });

beforeEach(async () => {
  await boss("POST", "/reset");
  db.exec("UPDATE drivers SET lat = 18.984, lng = 72.843"); // everybody at the depot
});

// ---- The countdown ----

test("the alert comes at once with a saved deadline; nothing moves before it, everything after it", async () => {
  await on(D1);
  await on(D2);
  await off(D1);
  const [alert] = await alerts();
  assert.equal(alert.pending, 5);
  assert.ok(alert.msLeft > 0 && alert.msLeft <= 300, String(alert.msLeft));
  assert.equal(db.prepare("SELECT assignAt FROM alerts WHERE number = ?").get(alert.number).assignAt, alert.assignAt);
  tick();
  assert.deepEqual([await stopsOf("D1"), await stopsOf("D2")], [FULL, []]);
  await timeUp();
  assert.deepEqual([await stopsOf("D1"), await stopsOf("D2"), await alerts()], [[], FULL, []]);

  const rows = await logged("handover");
  assert.deepEqual([rows.length, rows[0].reason, rows[0].actor, rows[0].fromName], [5, "auto", "system", "Asha Patil"]);
  const [told] = await alerts("autoAssigned");
  assert.deepEqual([told.driverName, told.details.loads.D2.newL, told.details.loads.D2.stops], ["Asha Patil", 1039.2, 5]);
  const message = async (who) => (await who("GET", "/my/route")).data.messages[0].kind;
  assert.deepEqual([await message(D1), await message(D2)], ["handoverOut", "handoverIn"]);
});

test("the driver returns: the countdown is cancelled, and the next one starts from the beginning", async () => {
  await on(D1);
  await on(D2);
  await off(D1);
  await on(D1);
  await timeUp();
  assert.deepEqual([await stopsOf("D1"), await alerts()], [FULL, []]);
  await off(D1);
  tick();
  assert.deepEqual(await stopsOf("D1"), FULL);
});

test("connection lost: the same countdown; a call of the app cancels it, and silence moves the dustbins", async () => {
  await on(D1);
  await on(D2);
  loseConnection("D1");
  assert.deepEqual((await alerts())[0].details, { cause: "connectionLost" });
  await D1("GET", "/my/route"); // back
  await timeUp();
  assert.deepEqual([await stopsOf("D1"), await alerts()], [FULL, []]);

  loseConnection("D1");
  await timeUp();
  assert.deepEqual([await stopsOf("D1"), await stopsOf("D2")], [[], FULL]);
  // Nobody switched this driver off: once the connection is back they simply go on.
  assert.equal((await D1("GET", "/my/route")).data.driver.isOnline, true);
});

test("assigned by hand: the countdown is cancelled and nothing moves twice", async () => {
  await on(D1);
  await on(D2);
  await on(D3);
  await off(D1);
  assert.equal((await assign(["D3"])).code, 200);
  await timeUp();
  assert.deepEqual([await stopsOf("D2"), await stopsOf("D3"), (await logged("handover")).length], [[], FULL, 5]);
  assert.deepEqual([await alerts(), await alerts("autoAssigned")], [[], []]);
});

test("only a part was assigned by hand: the rest gets a new countdown", async () => {
  await volume("T2", 500);
  await on(D1);
  await on(D2);
  await off(D1);
  const [before] = await alerts();
  await wait(200);
  await assign(["D2"]);
  const [rest] = await alerts();
  assert.deepEqual([rest.number, rest.pending], [before.number, 3]);
  assert.ok(rest.assignAt > before.assignAt);
  await on(D3);
  await wait(150); // the first deadline is over
  tick();
  assert.equal((await stopsOf("D1")).length, 3);
  await timeUp();
  assert.deepEqual([(await stopsOf("D1")).length, (await stopsOf("D3")).length], [0, 3]);
});

test("one stop moved or released by hand: also a new countdown for the rest", async () => {
  await on(D1);
  await on(D2);
  await off(D1);
  for (const change of [() => boss("PUT", "/fleet/stops/B005", { driverId: "D2" }), () => boss("POST", "/fleet/stops/B003/release")]) {
    const [{ assignAt }] = await alerts();
    await wait(20);
    assert.equal((await change()).code, 200);
    assert.ok((await alerts())[0].assignAt > assignAt);
  }
});

test("nobody on duty: the reason is shown and logged once, and the first driver on duty gets everything", async () => {
  await on(D1);
  await off(D1);
  await timeUp();
  tick();
  tick();
  const [alert] = await alerts();
  assert.deepEqual([alert.msLeft, alert.details.left.map((item) => [item.binId, item.reason]).toSorted()], [0, FULL.map((id) => [id, "noDriver"])]);
  assert.deepEqual((await logged("notMoved")).map((row) => [row.binId, row.reason, row.driverName]).toSorted(), FULL.map((id) => [id, "noDriver", "Asha Patil"]));
  await on(D2);
  tick();
  assert.deepEqual([await stopsOf("D2"), await alerts()], [FULL, []]);
});

test("an alert without a deadline, from an older version, gets the full time", async () => {
  await on(D1);
  await off(D1);
  db.exec("UPDATE alerts SET assignAt = NULL");
  tick();
  assert.ok((await alerts())[0].msLeft > 200);
});

// ---- All dustbins ----

test("all 5 go to one driver who has room, although three are on duty", async () => {
  await on(D1);
  await on(D2);
  await on(D3);
  await off(D1);
  await timeUp();
  assert.deepEqual([[], FULL], [await stopsOf("D2"), await stopsOf("D3")].toSorted((a, b) => a.length - b.length));
});

test("every priority moves", async () => {
  await on(D1);
  for (const [id, fill] of [["B004", 10], ["B011", 50], ["B014", 60]]) await boss("PATCH", `/bins/${id}/fill`, { fillPercentage: fill });
  await on(D2);
  await off(D1);
  await timeUp();
  assert.deepEqual([await stopsOf("D1"), await stopsOf("D2")], [[], FULL]);
});

test("the measured level counts, not a predicted one: 5 half-full dustbins fit beside 6 others", async () => {
  await on(D1);
  await on(D2);
  const mine = ["B001", "B002", "B006", "B007", "B008", "B009"];
  for (const id of mine) await boss("PATCH", `/bins/${id}/fill`, { fillPercentage: 90 });
  db.exec("UPDATE assignments SET driverId = 'D2' WHERE binId NOT IN ('B003', 'B004', 'B005', 'B011', 'B014')");
  db.exec("UPDATE assignments SET driverId = 'D1' WHERE binId IN ('B003', 'B004', 'B005', 'B011', 'B014')");
  db.exec("UPDATE bins SET fillPercentage = CASE WHEN id IN ('B003', 'B004', 'B005', 'B011', 'B014') THEN 50 ELSE 60 END");
  db.exec("DELETE FROM readings");
  const add = db.prepare("INSERT INTO readings (binId, level, source, at) VALUES (?, ?, 'simulated', ?)");
  for (const id of [...mine, ...FULL]) for (let minute = 12; minute >= 0; minute--) add.run(id, 50 - minute * 4, ago(minute * 60)); // rising fast
  const { moves, stuck, loads } = await plan(["D2"]);
  assert.deepEqual([moves.length, stuck], [5, []]);
  assert.deepEqual(loads.D2, { capacityL: 2000, limitL: 1800, collectedL: 0, assignedL: 864, newL: 600, stops: 5 });
});

test("the fullest first, also before an overdue one", async () => {
  await volume("T2", 500); // room for two
  await on(D1);
  await on(D2);
  db.prepare("UPDATE bins SET highSince = ? WHERE id = 'B004'").run(ago(5 * 3600)); // 78%, overdue
  await off(D1);
  await timeUp();
  assert.deepEqual(await stopsOf("D2"), ["B003", "B005"]);
});

test("one cannot take all: that driver gets as many as fit, and another one the rest", async () => {
  await volume("T2", 800); // 720 usable: 228 + 216 + 211.2
  await volume("T3", 500);
  await on(D1);
  await on(D2);
  await on(D3);
  await off(D1);
  await timeUp();
  assert.deepEqual([await stopsOf("D1"), await stopsOf("D2"), await stopsOf("D3")], [[], ["B003", "B005", "B014"], ["B004", "B011"]]);
});

test("full trucks: what is left shows for every driver how much is missing", async () => {
  await volume("T2", 500);
  await on(D1);
  await on(D2);
  await on(D3);
  await boss("PUT", "/fleet/drivers/D3", { maxStops: 1 });
  await off(D1);
  await timeUp();
  assert.deepEqual([(await stopsOf("D1")).length, (await stopsOf("D2")).length, (await stopsOf("D3")).length], [2, 2, 1]);
  const [{ details: { left } }] = await alerts();
  assert.deepEqual(left.map((item) => item.binId), ["B011", "B004"]); // fullest first
  assert.deepEqual(left[0].drivers, [{ driverId: "D2", reason: "nextTrip", needL: 196.8, freeL: 6 }, { driverId: "D3", reason: "stopLimit" }]);
  await boss("PUT", "/fleet/drivers/D3", { maxStops: 30 });
  tick(); // there is space now
  assert.deepEqual([await stopsOf("D1"), await alerts()], [[], []]);
});

test("no time left in the shift: how many minutes are missing", async () => {
  await on(D1);
  await on(D2);
  db.prepare("UPDATE drivers SET shiftStartedAt = ? WHERE id = 'D2'").run(ago(479 * 60));
  const { moves, stuck } = await plan(["D2"]);
  assert.equal(moves.length, 0);
  for (const { reason, drivers: [why] } of stuck) assert.ok(reason === "shiftLimit" && why.reason === "shiftLimit" && why.missingMin > 0, JSON.stringify(why));
});

test("dustbins that are being checked stay, also when the time is up", async () => {
  await on(D1);
  await on(D2);
  await D1("POST", "/my/stops/B005/collect", {});
  await D1("POST", "/my/stops/B003/collect", {});
  db.exec("UPDATE bins SET status = 'Partly collected' WHERE id = 'B003'; UPDATE verifications SET state = 'partly' WHERE binId = 'B003'");
  await off(D1);
  await timeUp();
  assert.deepEqual([await stopsOf("D1"), await stopsOf("D2")], [["B003", "B005"], ["B004", "B011", "B014"]]);
});

// ---- What the trucks hold ----

test("collected + assigned + new, before and after; the fleet shows the same total afterwards", async () => {
  await on(D1);
  await on(D2);
  db.exec("UPDATE trucks SET collectedL = 300 WHERE id = 'T2'");
  await boss("PUT", "/fleet/stops/B005", { driverId: "D2" });
  const { loads } = await plan(["D2", "D3"].slice(0, 1));
  assert.deepEqual(loads.D2, { capacityL: 2000, limitL: 1800, collectedL: 300, assignedL: 228, newL: 811.2, stops: 4 });
  await assign(["D2"]);
  const { load } = (await fleet()).drivers.find((driver) => driver.id === "D2");
  assert.deepEqual([load.collectedL, load.assignedL], [300, 1039.2]);
});

// ---- Why off duty ----

test("a driver must say why, and the handler sees it in the alert and the log", async () => {
  await on(D1);
  for (const why of [{}, { type: "tired" }, { type: "other" }, { type: "other", note: " x " }, { type: "connectionLost" }]) assert.equal((await off(D1, why)).code, 400, JSON.stringify(why));
  assert.deepEqual([(await fleet()).drivers[0].isOnline, await alerts()], [true, []]);
  for (const type of ["breakdown", "accident", "health", "fuel", "shiftEnded"]) {
    assert.equal((await off(D1, { type })).code, 200, type);
    assert.deepEqual((await alerts())[0].details, { cause: "offDuty", type });
    const [row] = await logged("driverAway");
    assert.deepEqual([row.reason, row.driverName, row.actor], [type, "Asha Patil", "driver-D1"]);
    await on(D1);
  }
  await off(D1, { type: "other", note: " Flat tyre " });
  assert.deepEqual((await alerts())[0].details, { cause: "offDuty", type: "other", note: "Flat tyre" });
  assert.equal((await logged("driverAway"))[0].note, "Flat tyre");
  assert.equal((await off(D1, {})).code, 200); // already off duty: nothing to explain
});

test("off duty without dustbins: no alert, but the reason is in the log", async () => {
  await on(D1);
  await on(D2);
  await off(D2, { type: "health" });
  assert.deepEqual([await alerts(), (await logged("driverAway")).map((row) => [row.driverName, row.reason])], [[], [["Ravi Shinde", "health"]]]);
});

test("the handler who switches a driver off is not asked", async () => {
  await on(D1);
  assert.equal((await boss("PUT", "/fleet/drivers/D1/duty", { isOnline: false })).code, 200);
  assert.deepEqual((await alerts())[0].details, { cause: "offDuty" });
});

test("I can't continue: the same reasons and the same countdown", async () => {
  await on(D1);
  await on(D2);
  assert.equal((await D1("POST", "/my/cant-continue", { type: "other" })).code, 400);
  assert.equal((await D1("POST", "/my/cant-continue", { type: "fuel" })).code, 201);
  assert.ok((await alerts())[0].msLeft > 0);
  await timeUp();
  assert.deepEqual(await stopsOf("D2"), FULL);
});
