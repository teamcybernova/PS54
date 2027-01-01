// SMS: who gets one, never twice, and a provider that can be replaced.
import { test, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";

const calls = [];
let status = 201;
const twilio = http.createServer((req, res) => {
  let body = "";
  req.on("data", (part) => { body += part; });
  req.on("end", () => {
    calls.push({ url: req.url, auth: req.headers.authorization, form: Object.fromEntries(new URLSearchParams(body)) });
    res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify({ sid: "SM1", message: "no" }));
  });
});
await new Promise((done) => twilio.listen(0, done));
const { db, decide, loginAs, stop, PASSWORD } = await import("./helpers.js");
const { sendWaitingSms } = await import("../services/smsService.js");
const { createTwilio } = await import("../services/sms/twilio.js");
const { tick } = await import("../services/watchService.js");
after(() => { stop(); twilio.close(); });

const boss = await loginAs("boss", "handler");
await boss("PUT", "/fleet/drivers/D1", { username: "asha", password: PASSWORD });
const D1 = await loginAs("asha");
const messages = () => db.prepare("SELECT phone, text, status FROM smsMessages ORDER BY number").all().map((row) => ({ ...row }));
const to = (phone) => messages().filter((row) => row.phone === phone);
const duty = (isOnline) => D1("PUT", "/my/duty", { isOnline, ...(!isOnline && { type: "shiftEnded" }) });

beforeEach(async () => {
  await boss("POST", "/reset");
  await boss("POST", "/fleet/reset");
  db.exec("DELETE FROM smsMessages; DELETE FROM smsSent;");
  await boss("PUT", "/fleet/drivers/D1", { phone: "+919800000001" });
  await boss("PUT", "/settings", { handlerPhones: "" });
  calls.length = 0;
  status = 201;
});

test("new stops: one message with all of them, and nothing for the same stop again", async () => {
  await duty(true);
  assert.equal(to("+919800000001").length, 1);
  assert.match(to("+919800000001")[0].text, /B003.*B004.*B005.*B011.*B014/);
  await duty(false);
  await boss("POST", "/fleet/drivers/D1/release");
  await duty(true);
  assert.equal(messages().length, 1);
  await boss("PATCH", "/bins/B001/fill", { fillPercentage: 90 });
  assert.match(to("+919800000001")[1].text, /B001/);
});

test("after a collection the same dustbin is a new stop", async () => {
  await duty(true);
  await D1("POST", "/my/stops/B005/collect", {});
  await decide(boss, "B005");
  await boss("PATCH", "/bins/B005/fill", { fillPercentage: 90 });
  assert.deepEqual(messages().map((row) => /B005/.test(row.text)), [true, true]);
});

test("without a phone number nothing is sent, and numbers are checked", async () => {
  await boss("PUT", "/fleet/drivers/D1", { phone: "" });
  await duty(true);
  assert.deepEqual(messages(), []);
  assert.equal((await boss("PUT", "/fleet/drivers/D1", { phone: "+91 98000-00002" })).data.phone, "+919800000002");
  for (const phone of ["98000", "hello", 5]) assert.equal((await boss("PUT", "/fleet/drivers/D1", { phone })).data.code, "badPhone");
  assert.equal((await boss("PUT", "/settings", { handlerPhones: "+919800000009, nope" })).code, 400);
});

test("overflow: every handler once, whether the sensor or a citizen says it", async () => {
  await boss("PUT", "/settings", { handlerPhones: "+919800000008, +919800000009" });
  tick();
  tick();
  assert.deepEqual([to("+919800000008").length, to("+919800000009").length], [1, 1]); // B005 is at 95%
  assert.match(to("+919800000008")[0].text, /B005/);
  const { send } = await import("./helpers.js");
  await send("POST", "/public/bins/B005/reports", { body: { kind: "overflow" } });
  assert.equal(messages().length, 2);
  await send("POST", "/public/bins/B001/reports", { body: { kind: "overflow" } });
  assert.equal(messages().length, 4);
});

test("test mode only writes a log, and the handler sees it", async () => {
  await duty(true);
  await sendWaitingSms();
  const { data } = await boss("GET", "/sms");
  assert.deepEqual([data.provider, data.isTest, data.messages[0].status], ["log", true, "logged"]);
  assert.equal(calls.length, 0);
  assert.equal((await D1("GET", "/sms")).code, 403);
});

const provider = () => createTwilio({ url: `http://127.0.0.1:${twilio.address().port}`, sid: "AC1", token: "secret", from: "+15550001111" });

test("a real provider: sent once, even when two rounds run at the same time", async () => {
  await duty(true);
  await Promise.all([sendWaitingSms(provider()), sendWaitingSms(provider())]);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "/2010-04-01/Accounts/AC1/Messages.json");
  assert.equal(calls[0].auth, "Basic " + Buffer.from("AC1:secret").toString("base64"));
  assert.deepEqual([calls[0].form.To, calls[0].form.From], ["+919800000001", "+15550001111"]);
  assert.equal(messages()[0].status, "sent");
});

test("busy or not reachable: tried again. Refused or unclear: not, so nobody gets it twice", async () => {
  await duty(true);
  status = 429;
  await sendWaitingSms(provider());
  assert.equal(messages()[0].status, "waiting");
  const closed = http.createServer().listen(0);
  await new Promise((done) => closed.once("listening", done));
  const { port } = closed.address();
  await new Promise((done) => closed.close(done));
  await sendWaitingSms(createTwilio({ url: `http://127.0.0.1:${port}`, sid: "AC1", token: "secret", from: "+1" }));
  assert.equal(messages()[0].status, "waiting");
  status = 500;
  await sendWaitingSms(provider());
  assert.equal(messages()[0].status, "failed");
  status = 201;
  await sendWaitingSms(provider());
  assert.equal(calls.length, 2);
});
