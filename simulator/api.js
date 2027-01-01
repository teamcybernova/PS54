// Calls to the simulated backend over HTTP, as a phone, a browser or an ESP32 makes them. Also counts what was
// refused, what failed and how long the answers took.
import http from "node:http";

const REFUSED = [403, 409, 429]; // the rules of the app said no. Anything else from 400 on is a mistake.

export class Api {
  constructor({ port, clock }) {
    this.port = port;
    this.clock = clock;
    this.agent = new http.Agent({ keepAlive: true, maxSockets: 1 }); // one call at a time
    this.calls = new Map(); // "GET /my/route" -> { count, ms, max }
    this.refusals = new Map(); // "POST /my/stops/collect notYourStop" -> how many times
    this.errors = []; // { at, text }
  }

  // Returns { code, data, headers }. Never throws for an answer with an error.
  async send(method, path, { body, headers } = {}) {
    const start = performance.now();
    const answer = await this.#ask(method, path, body, headers);
    const name = `${method} ${nameOf(path)}`;
    const call = this.calls.get(name) ?? { count: 0, ms: 0, max: 0 };
    const ms = performance.now() - start;
    this.calls.set(name, { count: call.count + 1, ms: call.ms + ms, max: Math.max(call.max, ms) });
    if (REFUSED.includes(answer.code)) {
      const key = `${name} ${answer.data.code ?? answer.data.error}`;
      this.refusals.set(key, (this.refusals.get(key) ?? 0) + 1);
    } else if (answer.code >= 400) this.errors.push({ at: this.clock.now, text: `${method} ${path} answered ${answer.code}: ${answer.data.error}` });
    return answer;
  }

  #ask(method, path, body, headers = {}, isAgain = false) {
    const text = body === undefined ? undefined : JSON.stringify(body);
    return new Promise((resolve, reject) => {
      const request = http.request({
        host: "127.0.0.1", port: this.port, path: `/api${path}`, method, agent: this.agent,
        headers: { ...headers, ...(text !== undefined && { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(text) }) },
      }, (response) => {
        const parts = [];
        response.on("data", (part) => parts.push(part));
        response.on("error", reject);
        response.on("end", () => resolve({ code: response.statusCode, headers: response.headers, data: JSON.parse(Buffer.concat(parts).toString() || "null") }));
      });
      // After a pause the server may have closed the connection that was kept open.
      request.on("error", (error) => (request.reusedSocket && error.code === "ECONNRESET" && !isAgain ? resolve(this.#ask(method, path, body, headers, true)) : reject(error)));
      request.end(text);
    });
  }

  // A person with a login. Logs in again when the session is over, like somebody at the login page.
  async login(username, password, role) {
    let cookie = null;
    const enter = async () => {
      const { code, data, headers } = await this.send("POST", "/auth/login", { body: { username, password, role } });
      if (code !== 200) throw new Error(`${username} cannot log in: ${data.error}`);
      cookie = headers["set-cookie"][0].split(";")[0];
    };
    await enter();
    return async (method, path, body) => {
      const answer = await this.send(method, path, { body, headers: { Cookie: cookie } });
      if (answer.code !== 401) return answer;
      this.errors.pop(); // expected after 12 hours
      await enter();
      return this.send(method, path, { body, headers: { Cookie: cookie } });
    };
  }

  close() { this.agent.destroy(); }
}

// The same name for every dustbin and number.
const nameOf = (path) => path.split("?")[0].split("/").filter((part) => !/^([BDT]?\d+)$/.test(part)).join("/");
