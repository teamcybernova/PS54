// Citizens: the live photo, the place, the limits and the ticket number.
import { test, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { citizenReport, db, decide, JPEG, loginAs, PASSWORD, send, stop } from "./helpers.js";

after(stop);
const boss = await loginAs("boss", "handler");
await boss("PUT", "/fleet/drivers/D1", { username: "asha", password: PASSWORD });
const D1 = await loginAs("asha");
const reports = async () => (await boss("GET", "/reviews")).data.reports;
const track = (ticket, address = "10.1.0.1") => send("GET", `/public/tickets/${ticket}`, { headers: { "X-Forwarded-For": address } });
const count = (table) => db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
const place = (id, metresNorth) => { // a place so many metres north of the dustbin
  const bin = db.prepare("SELECT latitude, longitude FROM bins WHERE id = ?").get(id);
  return { latitude: bin.latitude + metresNorth / 111_195, longitude: bin.longitude };
};
let visitor = 0;
const somebody = () => `10.2.0.${++visitor}`; // the limits are for each address

beforeEach(() => boss("POST", "/reset"));

test("the place: 10 m, plus the GPS error up to 20 m", async () => {
  const at = async (metres, accuracy) => (await citizenReport(somebody(), "B001", { ...place("B001", metres), accuracy })).data;
  assert.ok((await at(9, 0)).ticket);
  assert.equal((await at(12, 0)).code, "tooFar");
  assert.ok((await at(24, 15)).ticket);
  assert.ok((await at(29, 50)).ticket); // not 10 + 50
  const far = await at(32, 50);
  assert.deepEqual([far.code, far.metres], ["tooFar", 32]);
  assert.equal(far.latitude, undefined);
});

test("weak GPS must be tried again, and no or a strange place is refused", async () => {
  const weak = await citizenReport(somebody(), "B001", { accuracy: 51 });
  assert.deepEqual([weak.code, weak.data.code, weak.data.metres], [400, "gpsWeak", 51]);
  for (const changes of [{ latitude: undefined }, { longitude: null }, { latitude: "18.9" }, { latitude: 91 }, { accuracy: undefined }, { accuracy: -1 }]) {
    assert.equal((await citizenReport(somebody(), "B001", changes)).data.code, "needsGps");
  }
  assert.equal(count("citizenReports") + count("reportTickets"), 0);
});

test("the handler can change the distance, and nobody else", async () => {
  assert.equal((await D1("PUT", "/settings", { reportMetres: 400 })).code, 403);
  assert.equal((await boss("PUT", "/settings", { reportMetres: 0 })).code, 400);
  await boss("PUT", "/settings", { reportMetres: 100 });
  assert.equal((await citizenReport(somebody(), "B001", { ...place("B001", 99), accuracy: 0 })).code, 201);
  await boss("PUT", "/settings", { reportMetres: 10 });
});

test("a photo is needed, and its token works once, for one dustbin, for two minutes", async () => {
  const code = async (id, changes) => (await citizenReport(somebody(), id, changes)).data.code;
  assert.equal(await code("B001", { photo: undefined }), "needsPhoto");
  assert.equal(await code("B001", { token: undefined }), "photoExpired");
  assert.equal(await code("B001", { token: "made-up" }), "photoExpired");

  const { token, seconds } = (await send("POST", "/public/bins/B001/token")).data;
  assert.equal(seconds, 120);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM reportTokens WHERE hash = ?").get(token).n, 0); // only its fingerprint
  assert.equal(await code("B002", { token }), "photoExpired");
  assert.equal(await code("B001", { token, accuracy: 80 }), "gpsWeak"); // can be tried again with the same photo
  assert.equal(await code("B001", { token, photo: "aGVsbG8=" }), "badPhoto");
  assert.equal(await code("B001", { token }), undefined);
  assert.equal(await code("B001", { token }), "photoExpired");

  const late = (await send("POST", "/public/bins/B001/token")).data.token;
  db.prepare("UPDATE reportTokens SET expiresAt = ?").run(new Date(Date.now() - 1000).toISOString());
  assert.equal(await code("B001", { token: late }), "photoExpired");
});

test("the same report from the same address only once in 30 minutes", async (t) => {
  const me = somebody();
  assert.equal((await citizenReport(me, "B003")).code, 201);
  assert.equal((await citizenReport(me, "B003")).data.code, "repeatReport");
  assert.equal((await citizenReport(me, "B003", { kind: "damage" })).code, 201);
  assert.equal((await citizenReport(me, "B004")).code, 201);
  assert.equal((await citizenReport(somebody(), "B003")).code, 201);
  const later = Date.now() + 31 * 60_000;
  t.mock.method(Date, "now", () => later);
  assert.equal((await citizenReport(me, "B003")).code, 201);
});

test("a ticket is followed from received to resolved or rejected", async () => {
  const before = (await boss("GET", "/bins/B001")).data.status;
  const { ticket } = (await citizenReport(somebody(), "B001")).data;
  const status = async () => (await track(ticket)).data.status;
  assert.equal(await status(), "received");
  assert.equal((await boss("GET", "/bins/B001")).data.status, before); // nothing changes before the handler looked

  const [{ number }] = await reports();
  const say = (decision, n = number) => boss("POST", `/citizen-reports/${n}`, { decision });
  await say("review");
  assert.equal(await status(), "inReview");
  assert.equal((await boss("GET", "/bins/B001")).data.status, before);
  assert.equal((await say("review")).data.code, "alreadyDecided");

  await boss("PUT", "/fleet/drivers/D1/duty", { isOnline: true });
  await say("collect");
  assert.equal(await status(), "inReview"); // a driver is on the way
  await D1("POST", "/my/stops/B001/collect", {});
  await decide(boss, "B001");
  assert.equal(await status(), "resolved");

  const second = (await citizenReport(somebody(), "B002", { kind: "damage" })).data.ticket;
  await say("rejected", (await reports())[0].number);
  assert.equal((await track(second)).data.status, "rejected");
  assert.equal((await say("party")).code, 400);
});

test("a ticket says nothing about people, and unknown numbers say nothing", async () => {
  const { ticket } = (await citizenReport(somebody(), "B001")).data;
  const { data } = await track(ticket);
  assert.deepEqual(Object.keys(data).toSorted(), ["binId", "createdAt", "kind", "location", "status"]);
  assert.equal((await track("1234567890")).data.code, "ticketMissing");
  assert.equal((await track("' OR 1=1 --")).code, 404);
  const codes = [];
  for (let i = 0; i < 31; i++) codes.push((await track("1234567890", "10.3.0.1")).code);
  assert.deepEqual([codes[29], codes[30]], [404, 429]); // nobody can try many numbers
});

test("only the handler sees the photos, each with its distance", async () => {
  await citizenReport(somebody(), "B001", { ...place("B001", 6) });
  await citizenReport(somebody(), "B001");
  const [{ photos, count: people }] = await reports();
  assert.deepEqual([people, photos.length, photos[0].distanceM], [2, 2, 6]);
  for (const { photoId } of photos) {
    assert.equal((await send("GET", `/photos/${photoId}`)).code, 401);
    assert.equal((await D1("GET", `/photos/${photoId}`)).code, 403);
  }
  const cookie = { Cookie: boss.cookie };
  const { base } = await import("./helpers.js");
  const picture = await fetch(`${base}/photos/${photos[0].photoId}`, { headers: cookie });
  assert.equal(Buffer.from(await picture.arrayBuffer()).toString("base64"), JPEG);
  assert.equal((await D1("POST", "/citizen-reports/1", { decision: "done" })).code, 403);
});

test("no address and no place are saved", async () => {
  await citizenReport("10.9.9.9", "B001");
  const all = JSON.stringify([db.prepare("SELECT * FROM reportTickets").all(), db.prepare("SELECT * FROM citizenReports").all()]);
  assert.doesNotMatch(all, /10\.9\.9\.9|latitude|longitude/);
});
