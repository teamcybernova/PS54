// Run with: npm test   (uses a temporary database, your real data is safe)
import { test, before, after } from "node:test";
import assert from "node:assert/strict";

process.env.DB_FILE = ":memory:";
process.env.OSRM_URL ??= ""; // tests never ask the internet
const { default: app } = await import("../app.js");
const { saveHandler } = await import("../services/authService.js");
let server, base, cookie;

before(async () => {
  server = app.listen(0);
  await new Promise((done) => server.once("listening", done));
  base = `http://127.0.0.1:${server.address().port}/api`;
  // These tests use the handler's login. All sample drivers are Offline, so no bin is locked.
  await saveHandler("boss", "test-password");
  const res = await fetch(base + "/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: "boss", password: "test-password", role: "handler" }),
  });
  cookie = res.headers.get("set-cookie").split(";")[0];
});
after(() => server.close());

async function call(method, path, body) {
  const res = await fetch(base + path, {
    method,
    headers: { "Content-Type": "application/json", Cookie: cookie },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
  return { code: res.status, data: await res.json() };
}
const newBin = { location: "Test Street", latitude: 19, longitude: 72.8, fillPercentage: 10 };

test("sample data: 15 bins with every field", async () => {
  const { code, data } = await call("GET", "/bins");
  assert.equal(code, 200);
  assert.equal(data.length, 15);
  assert.deepEqual(Object.keys(data[0]), [
    "id", "location", "latitude", "longitude", "fillPercentage", "priority", "status", "lastUpdated", "sizeL", "onHold", "highSince", "wanted", "fullSince", "wasteType", "isOverdue", "sensor", "fullAt", "fillPerHour", "flags",
  ]);
});

test("stats match the bins", async () => {
  const bins = (await call("GET", "/bins")).data;
  const { data } = await call("GET", "/dashboard/stats");
  assert.equal(data.totalBins, bins.length);
  assert.equal(data.highPriority, bins.filter((b) => b.priority === "High").length);
  assert.equal(data.highPriority + data.mediumPriority + data.lowPriority, bins.length);
  assert.equal(data.collectionRequired, bins.filter((b) => b.status === "Collection Required").length);
  assert.equal(data.totalLocations, 14); // two bins share Crawford Market
});

test("priority is correct at every boundary", async () => {
  const expected = { 0: "Low", 25: "Low", 40: "Low", 41: "Medium", 60: "Medium", 75: "Medium", 76: "High", 90: "High", 100: "High" };
  for (const [fill, priority] of Object.entries(expected)) {
    const { code, data } = await call("PATCH", "/bins/B001/fill", { fillPercentage: Number(fill) });
    assert.equal(code, 200);
    assert.equal(data.priority, priority, `${fill}%`);
  }
});

test("invalid fill values are rejected and change nothing", async () => {
  const old = (await call("GET", "/bins/B002")).data;
  for (const bad of [-1, 101, "50", null, "abc"]) {
    const { code, data } = await call("PATCH", "/bins/B002/fill", { fillPercentage: bad });
    assert.equal(code, 400);
    assert.ok(data.fields.fillPercentage);
  }
  assert.equal((await call("PATCH", "/bins/B002/fill")).code, 400);
  assert.deepEqual((await call("GET", "/bins/B002")).data, old);
});

test("add, read, edit and delete a bin", async () => {
  const added = await call("POST", "/bins", { ...newBin, id: "t-1", priority: "High" });
  assert.equal(added.code, 201);
  assert.equal(added.data.id, "T-1");
  assert.equal(added.data.priority, "Low"); // a priority sent by the client is ignored
  assert.equal((await call("POST", "/bins", { ...newBin, id: "T-1" })).code, 409);

  const edited = await call("PUT", "/bins/T-1", { location: "New Street", fillPercentage: 80 });
  assert.equal(edited.data.location, "New Street");
  assert.equal(edited.data.priority, "High");
  assert.equal(edited.data.status, "Collection Required");
  assert.ok(edited.data.lastUpdated >= added.data.lastUpdated);

  assert.equal((await call("DELETE", "/bins/T-1")).code, 200);
  for (const [method, path, body] of [["GET", ""], ["DELETE", ""], ["PUT", "", { location: "x" }], ["PATCH", "/fill", { fillPercentage: 1 }]]) {
    assert.equal((await call(method, "/bins/T-1" + path, body)).code, 404);
  }
});

test("a bin without an ID gets the next free one", async () => {
  const { data } = await call("POST", "/bins", newBin);
  assert.equal(data.id, "B016");
  await call("DELETE", "/bins/B016");
});

test("bad bins are rejected with a message for each field", async () => {
  const { code, data } = await call("POST", "/bins", { location: " ", latitude: 200, fillPercentage: 5 });
  assert.equal(code, 400);
  assert.deepEqual(Object.keys(data.fields).sort(), ["latitude", "location", "longitude"]);
  assert.equal((await call("POST", "/bins", "{broken")).code, 400);
  assert.equal((await call("PUT", "/bins/B001", {})).code, 400);
});

test("status is separate from priority", async () => {
  const pending = await call("PATCH", "/bins/B003/status", { status: "Pending" });
  assert.equal(pending.data.priority, "High");
  assert.equal(pending.data.status, "Pending");
  assert.equal((await call("PATCH", "/bins/B003/status", { status: "Lost" })).code, 400);
});

test("the handler cannot mark a dustbin as collected, in any way", async () => {
  await call("PATCH", "/bins/B003/fill", { fillPercentage: 90 });
  const before = (await call("GET", "/collections")).data.totalCollections;
  const tries = [
    ["PATCH", "/bins/B003/status", { status: "Collected" }], ["PATCH", "/bins/B003/status", { status: "Collected", emptyBin: true }],
    ["PUT", "/bins/B003", { status: "Collected" }], ["PUT", "/bins/B003", { status: "Collected", fillPercentage: 0 }],
    ["POST", "/bins", { location: "X", latitude: 19, longitude: 72.8, fillPercentage: 0, status: "Collected" }],
  ];
  for (const [method, path, body] of tries) assert.equal((await call(method, path, body)).code, 400, `${method} ${JSON.stringify(body)}`);
  assert.equal((await call("GET", "/bins/B003")).data.fillPercentage, 90);
  assert.ok(!(await call("GET", "/settings")).data.statuses.includes("Collected"));

  // A level typed in by the handler is not a sensor that saw the waste go.
  assert.equal((await call("PATCH", "/bins/B003/fill", { fillPercentage: 2 })).data.status, "Pending");
  await call("PATCH", "/bins/B003/fill", { fillPercentage: 90 });
  assert.equal((await call("PUT", "/bins/B003", { fillPercentage: 0 })).data.status, "Pending");
  assert.equal((await call("GET", "/collections")).data.totalCollections, before);
});

test("a sensor's sudden drop is detected as a collection", async () => {
  const before = (await call("GET", "/collections")).data.totalCollections;
  await call("PATCH", "/bins/B005/fill", { fillPercentage: 80 });
  assert.equal((await call("PATCH", "/bins/B005/fill", { fillPercentage: 70 })).data.status, "Pending");
  assert.equal((await call("POST", "/bins/B005/simulate-empty", { level: 2 })).data.status, "Collected");
  const history = (await call("GET", "/collections")).data;
  assert.equal(history.totalCollections, before + 1);
  assert.equal(history.recent[0].fillPercentage, 70);
});

test("filters", async () => {
  const { data } = await call("GET", "/bins?priority=High&status=Collection%20Required");
  assert.ok(data.length > 0 && data.every((b) => b.priority === "High"));
  assert.equal((await call("GET", "/bins?priority=Huge")).code, 400);
});

test("simulation never lowers a bin or goes over 100", async () => {
  const old = Object.fromEntries((await call("GET", "/bins")).data.map((b) => [b.id, b.fillPercentage]));
  for (let i = 0; i < 40; i++) await call("POST", "/simulate");
  const { data } = await call("GET", "/bins");
  assert.ok(data.every((b) => b.fillPercentage >= old[b.id] && b.fillPercentage === 100 && b.priority === "High"));
});

test("a shared location is saved, updated, checked and deleted", async () => {
  const path = "/locations/3f2b8c1e-5d47-4a90-8e6b-1c2d3e4f5a6b";
  assert.equal((await call("GET", path)).code, 404);
  const first = await call("PUT", path, { latitude: 18.98, longitude: 72.83, accuracy: 25 });
  assert.equal(first.code, 200);
  await call("PUT", path, { latitude: 19.01, longitude: 72.84 });
  const { data } = await call("GET", path);
  assert.deepEqual([data.latitude, data.longitude, data.accuracy], [19.01, 72.84, null]);

  assert.equal((await call("PUT", path, { latitude: 91, longitude: 72 })).code, 400);
  assert.equal((await call("PUT", path, { latitude: 19 })).code, 400);
  assert.equal((await call("PUT", "/locations/me", { latitude: 19, longitude: 72 })).code, 400);
  assert.equal((await call("GET", "/locations")).code, 404); // nobody can list all locations

  assert.equal((await call("DELETE", path)).code, 200);
  assert.equal((await call("GET", path)).code, 404);
});

test("an old location is removed", async () => {
  const { db } = await import("../database/db.js");
  const id = "00000000-0000-4000-8000-000000000001";
  const old = new Date(Date.now() - 25 * 3_600_000).toISOString();
  db.prepare("INSERT INTO locations VALUES (?, 19, 72, 10, ?)").run(id, old);
  assert.equal((await call("GET", "/locations/" + id)).code, 404);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM locations").get().n, 0);
});

test("reset, settings, health and unknown addresses", async () => {
  assert.equal((await call("POST", "/reset")).code, 200);
  assert.equal((await call("GET", "/bins/B001")).data.fillPercentage, 25);
  assert.equal((await call("GET", "/settings")).data.priorityThresholds.lowMax, 40);
  assert.equal((await call("GET", "/health")).data.status, "ok");
  assert.equal((await call("GET", "/nothing")).code, 404);
});
