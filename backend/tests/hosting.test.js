// The website on Netlify and the backend on Render: visitors arrive through several proxies.
import { test, after } from "node:test";
import assert from "node:assert/strict";

const SITE = "https://my-site.netlify.app";
process.env.TRUST_PROXY = "2";
process.env.ALLOWED_ORIGINS = SITE;
const { send, stop, PASSWORD } = await import("./helpers.js");

after(stop);
const through = (visitor) => ({ Origin: SITE, "X-Forwarded-Proto": "https", "X-Forwarded-For": `${visitor}, 10.9.9.9` });
const login = (visitor, password = PASSWORD, headers = {}) =>
  send("POST", "/auth/login", { body: { username: "boss", password, role: "handler" }, headers: { ...through(visitor), ...headers } });

test("a login through the website works, and the cookie is only for https", async () => {
  const { code, headers } = await login("10.0.0.1");
  assert.equal(code, 200);
  assert.match(headers.get("set-cookie"), /; Secure/);
});

test("other websites are still refused", async () => {
  assert.equal((await login("10.0.0.1", PASSWORD, { Origin: "https://evil.example" })).code, 403);
});

test("wrong passwords of one visitor do not stop another one", async () => {
  for (let i = 0; i < 5; i++) assert.equal((await login("10.0.0.2", "wrong-password")).code, 401);
  assert.equal((await login("10.0.0.2")).code, 429);
  assert.equal((await login("10.0.0.3")).code, 200);
});

test("an address that the visitor made up is not believed", async () => {
  const faked = (number) => login("10.0.0.4", "wrong-password", { "X-Forwarded-For": `1.1.1.${number}, 10.0.0.4, 10.9.9.9` });
  for (let i = 0; i < 5; i++) assert.equal((await faked(i)).code, 401);
  assert.equal((await faked(9)).code, 429);
});
