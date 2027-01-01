// Logins, and what each role may do.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { db, decide, send, loginAs, stop, HERE, PASSWORD } from "./helpers.js";

after(stop);
const boss = await loginAs("boss", "handler");
await boss("PUT", "/fleet/drivers/D1", { username: "asha", password: PASSWORD });
const asha = await loginAs("asha");

// Every address, so that a new one without a role check is noticed.
const HANDLER_ONLY = [
  ["GET", "/bins"], ["GET", "/bins/B001"], ["POST", "/bins"], ["PUT", "/bins/B001"], ["DELETE", "/bins/B001"],
  ["PATCH", "/bins/B001/fill"], ["PATCH", "/bins/B001/status"],
  ["GET", "/bins/B001/readings"], ["PUT", "/bins/B001/sensor"], ["POST", "/bins/B001/sensor/key"], ["DELETE", "/bins/B001/sensor"],
  ["POST", "/bins/B001/simulate-empty"], ["GET", "/reviews"], ["POST", "/problems/1"], ["POST", "/alerts/1/seen"], ["GET", "/photos/1"], ["GET", "/reports"], ["GET", "/sms"], ["POST", "/citizen-reports/1"], ["GET", "/impact"], ["GET", "/hotspots"], ["GET", "/checklists"], ["GET", "/unloads"], ["GET", "/demo"], ["POST", "/checklists/1"], ["POST", "/bins/B001/end-hold"], ["POST", "/reviews/1"],
  ["GET", "/settings"], ["PUT", "/settings"], ["GET", "/dashboard/stats"], ["GET", "/collections"], ["POST", "/simulate"], ["POST", "/reset"],
  ["GET", "/fleet"], ["POST", "/fleet/reset"], ["POST", "/fleet/trucks"], ["PUT", "/fleet/trucks/T1"], ["DELETE", "/fleet/trucks/T1"],
  ["POST", "/fleet/trucks/T1/unloaded"], ["POST", "/fleet/drivers/D1/new-shift"],
  ["POST", "/fleet/drivers"], ["PUT", "/fleet/drivers/D1"], ["DELETE", "/fleet/drivers/D1"], ["PUT", "/fleet/drivers/D1/duty"],
  ["POST", "/fleet/drivers/D1/release"], ["POST", "/fleet/drivers/D1/handover"], ["POST", "/fleet/drivers/D1/handover/plan"], ["PUT", "/fleet/stops/B005"], ["POST", "/fleet/stops/B005/release"], ["POST", "/fleet/checks/1"], ["GET", "/alerts/urgent"],
];
const DRIVER_ONLY = [
  ["GET", "/my/route"], ["PUT", "/my/duty"], ["POST", "/my/checklist"], ["PUT", "/my/position"], ["POST", "/my/stops/B001/collect"], ["POST", "/my/stops/B001/undo"], ["POST", "/my/unload"], ["POST", "/my/cant-continue"], ["POST", "/my/stops/B001/problem"],
];
const BOTH = [["POST", "/roads"], ["PUT", "/locations/x"], ["GET", "/locations/x"], ["DELETE", "/locations/x"]];

const body = (method) => (method === "GET" ? undefined : {});

test("without a login every address answers 401", async () => {
  for (const [method, path] of [...HANDLER_ONLY, ...DRIVER_ONLY, ...BOTH]) {
    assert.equal((await send(method, path, { body: body(method) })).code, 401, `${method} ${path}`);
    assert.equal((await send(method, path, { body: body(method), cookie: "session=wrong" })).code, 401, `${method} ${path}`);
  }
  assert.equal((await send("GET", "/health")).code, 200);
  assert.deepEqual((await send("GET", "/auth/me")).data, { user: null });
});

test("a driver may not use the handler's addresses, and nothing changes", async () => {
  const old = [(await boss("GET", "/bins")).data, (await boss("GET", "/fleet")).data];
  for (const [method, path] of HANDLER_ONLY) {
    assert.equal((await asha(method, path, body(method))).code, 403, `${method} ${path}`);
  }
  assert.deepEqual([(await boss("GET", "/bins")).data, (await boss("GET", "/fleet")).data], old);
});

test("the handler may not use the driver's addresses", async () => {
  for (const [method, path] of DRIVER_ONLY) {
    assert.equal((await boss(method, path, body(method))).code, 403, `${method} ${path}`);
  }
});

test("the cookie is HttpOnly and SameSite, and passwords and tokens are not saved as text", async () => {
  const res = await send("POST", "/auth/login", { body: { username: "ASHA", password: PASSWORD, role: "driver" } });
  assert.deepEqual(res.data.user, { username: "asha", role: "driver", driverId: "D1", name: "Asha Patil" });
  const cookie = res.headers.get("set-cookie");
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Strict/);
  const saved = JSON.stringify([db.prepare("SELECT * FROM users").all(), db.prepare("SELECT * FROM sessions").all()]);
  assert.ok(!saved.includes(PASSWORD));
  assert.ok(!saved.includes(cookie.split(";")[0].split("=")[1]));
  assert.ok(!JSON.stringify((await boss("GET", "/fleet")).data).includes("passwordHash"));
});

test("a wrong password, unknown name and wrong login type get the same answer", async () => {
  const answers = [];
  for (const login of [
    { username: "asha", password: "wrong-password", role: "driver" },
    { username: "nobody", password: PASSWORD, role: "driver" },
    { username: "asha", password: PASSWORD, role: "handler" },
    {},
  ]) answers.push(await send("POST", "/auth/login", { body: login }));
  assert.ok(answers.every(({ code, data }) => code === 401 && data.error === answers[0].data.error));
});

test("repeated wrong passwords are stopped, also when sent at once", async () => {
  await boss("PUT", "/fleet/drivers/D2", { username: "ravi", password: PASSWORD });
  const wrong = () => send("POST", "/auth/login", { body: { username: "ravi", password: "wrong-password", role: "driver" } });
  const codes = (await Promise.all(Array.from({ length: 8 }, wrong))).map((res) => res.code).sort();
  assert.deepEqual(codes, [401, 401, 401, 401, 401, 429, 429, 429]);
  await assert.rejects(loginAs("ravi"), /Too many/); // the right password has to wait too
  await loginAs("asha"); // others can still log in
});

test("logout and an old session", async () => {
  const again = await loginAs("asha");
  assert.equal((await again("GET", "/my/route")).code, 200);
  await again("POST", "/auth/logout");
  assert.equal((await again("GET", "/my/route")).code, 401);

  const old = await loginAs("asha");
  db.prepare("UPDATE sessions SET expiresAt = ? WHERE rowid = (SELECT MAX(rowid) FROM sessions)").run(new Date(Date.now() - 1000).toISOString());
  assert.equal((await old("GET", "/my/route")).code, 401);
});

test("other websites are refused", async () => {
  const from = (origin, headers) => send("POST", "/simulate", { cookie: boss.cookie, headers: { Origin: origin, ...headers } });
  assert.equal((await from("https://evil.example")).code, 403);
  assert.equal((await from("null")).code, 403);
  assert.equal((await from(HERE)).code, 200);
  // A phone that opens the laptop's own address, through Vite.
  assert.equal((await from("http://192.168.1.5:5173", { "X-Forwarded-Host": "192.168.1.5:5173" })).code, 200);

  const cors = async (origin) => (await send("GET", "/health", { headers: { Origin: origin } })).headers.get("access-control-allow-origin");
  assert.equal(await cors("https://evil.example"), null);
  assert.equal(await cors(HERE), HERE);
});

test("driver logins: checked, changed and deleted with the driver", async () => {
  const code = async (changes) => (await boss("PUT", "/fleet/drivers/D3", changes)).data.code;
  assert.equal(await code({ username: "imran" }), "badPassword"); // a new login needs a password
  assert.equal(await code({ username: "imran", password: "short" }), "badPassword");
  assert.equal(await code({ username: "a b", password: PASSWORD }), "badUsername");
  assert.equal(await code({ username: "Asha", password: PASSWORD }), "usernameUsed");
  assert.equal(await code({ username: "boss", password: PASSWORD }), "usernameUsed");

  const added = await boss("POST", "/fleet/drivers", { name: "Sam", placeId: "B001", truckId: "T4", username: "sam", password: PASSWORD });
  assert.equal(added.code, 201);
  const sam = await loginAs("sam");
  assert.equal((await sam("GET", "/my/route")).data.plate, "MH-01-DEMO-4");

  await boss("PUT", `/fleet/drivers/${added.data.id}`, { password: "another-password" });
  assert.equal((await sam("GET", "/my/route")).code, 401); // a new password ends old sessions
  const samAgain = await loginAs("sam", "driver", "another-password");
  assert.equal((await boss("DELETE", `/fleet/drivers/${added.data.id}`)).code, 200);
  assert.equal((await samAgain("GET", "/my/route")).code, 401);
});

test("trucks and drivers are checked", async () => {
  const code = async (method, path, data) => (await boss(method, path, data)).data.code;
  assert.equal(await code("POST", "/fleet/trucks", { plate: " " }), "needsPlate");
  assert.equal(await code("POST", "/fleet/trucks", { plate: "mh 01 demo 1" }), "plateUsed");
  const truck = (await boss("POST", "/fleet/trucks", { plate: "mh-02-ab-9", capacityL: 1000 })).data;
  assert.deepEqual([truck.id, truck.plate], ["T5", "MH-02-AB-9"]);
  assert.equal((await boss("PUT", "/fleet/trucks/T5", { plate: "MH-02-AB-10" })).data.plate, "MH-02-AB-10");

  assert.equal(await code("POST", "/fleet/drivers", { name: "", placeId: "B001" }), "needsName");
  assert.equal(await code("POST", "/fleet/drivers", { name: "X" }), "needsPlace");
  assert.equal(await code("PUT", "/fleet/drivers/D4", { truckId: "T1" }), "truckUsed");
  assert.equal(await code("PUT", "/fleet/drivers/D4/duty", { isOnline: true }), "needsTruck");
  assert.equal((await boss("PUT", "/fleet/drivers/D4", { truckId: "T5" })).data.assignedTruckId, "T5");
  assert.equal((await boss("DELETE", "/fleet/trucks/T5")).code, 200);
  assert.equal((await boss("GET", "/fleet")).data.drivers.find((d) => d.id === "D4").assignedTruckId, null);

  await boss("PUT", "/fleet/drivers/D1/duty", { isOnline: true });
  assert.equal(await code("PUT", "/fleet/drivers/D1", { truckId: null }), "onDuty");
  assert.equal(await code("DELETE", "/fleet/trucks/T1"), "onDuty");
  assert.equal((await boss("PUT", "/fleet/drivers/D1", { name: "Asha P" })).data.name, "Asha P"); // the name can change on duty
});

test("a driver sees and collects only their own stops", async () => {
  await boss("POST", "/reset"); // the logins of sample drivers stay
  await boss("PUT", "/fleet/drivers/D1/duty", { isOnline: true });
  await boss("PUT", "/bins/B011", { status: "Pending" }); // taken off the route
  const { data } = await asha("GET", "/my/route");
  assert.deepEqual(data.stops.map((bin) => bin.id).sort(), ["B003", "B004", "B005", "B014"]);
  assert.equal(data.driver.id, "D1");

  assert.equal((await asha("POST", "/my/stops/B011/collect", {})).code, 403);
  assert.equal((await asha("POST", "/my/stops/B001/collect", {})).code, 403);
  const done = await asha("POST", "/my/stops/B005/collect", {});
  assert.equal(done.data.status, "Verifying");
  await decide(boss, "B005");
  assert.deepEqual((await asha("GET", "/my/route")).data.done, ["B005"]);
});
