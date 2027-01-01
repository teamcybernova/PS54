// Starts the app with a temporary database and logs people in. Import this before anything else.
process.env.DB_FILE = ":memory:";
process.env.OSRM_URL ??= ""; // tests never ask the internet
const { default: app } = await import("../app.js");
const { saveHandler } = await import("../services/authService.js");
export const { db } = await import("../database/db.js");

export const PASSWORD = "test-password";
export const HERE = "http://localhost:5173"; // the website's own address

const server = app.listen(0);
await new Promise((done) => server.once("listening", done));
export const base = `http://127.0.0.1:${server.address().port}/api`;
export const stop = () => server.close();
await saveHandler("boss", PASSWORD);

// Most tests are about the dustbins that must be collected. capacity.test.js tests the ones on the way.
db.exec("INSERT INTO settings (name, value) VALUES ('topUpKm', '0')");

export async function send(method, path, { body, cookie, headers } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: { "Content-Type": "application/json", ...(cookie && { Cookie: cookie }), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { code: res.status, data: await res.json(), headers: res.headers };
}

export const GOOD_TRUCK = { items: { fuel: true, tyres: true, brakes: true, lift: true } };

// Returns a function that makes calls with this person's cookie.
export async function loginAs(username, role = "driver", password = PASSWORD) {
  const { code, data, headers } = await send("POST", "/auth/login", { body: { username, password, role } });
  if (code !== 200) throw new Error(data.error);
  const cookie = headers.get("set-cookie").split(";")[0];
  const call = (method, path, body) => send(method, path, { body, cookie });
  // A driver fills in the shift checklist before going on duty. checklist.test.js tests that part with "call".
  const callAsDriver = async (method, path, body) => {
    if (path === "/my/duty" && body?.isOnline === true) await call("POST", "/my/checklist", GOOD_TRUCK);
    return call(method, path, body);
  };
  return Object.assign(role === "driver" ? callAsDriver : call, { cookie, call });
}

// A citizen at the dustbin takes a photo and sends it. changes: what is different from a good report.
export const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(300, 7)]).toString("base64");
export async function citizenReport(address, id, changes = {}) {
  const headers = { "X-Forwarded-For": address };
  const { latitude, longitude } = db.prepare("SELECT latitude, longitude FROM bins WHERE id = ?").get(id);
  const { token } = (await send("POST", `/public/bins/${id}/token`, { headers })).data;
  return send("POST", `/public/bins/${id}/reports`, { headers, body: { kind: "overflow", photo: JPEG, token, latitude, longitude, accuracy: 5, ...changes } });
}

// The handler (boss) decides about a stop that a driver marked as collected.
export async function decide(boss, binId, approve = true, reason = "Checked by phone") {
  const { verifications } = (await boss("GET", "/reviews")).data;
  return boss("POST", `/reviews/${verifications.find((check) => check.binId === binId).number}`, { approve, reason });
}
