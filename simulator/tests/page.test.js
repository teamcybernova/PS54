// The page to watch a run: it shows the state and can pause it, but only from this computer.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { finish, start } from "./start.js";

const folder = mkdtempSync(path.join(tmpdir(), "ps54-sim-"));
after(() => rmSync(folder, { recursive: true, force: true }));
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test("the page shows the run and can pause it, but not for another website", async () => {
  const child = start(50630, ["--hours", "8", "--speed", "60", "--drivers", "2", "--bins", "10", "--seed", "page", "--out", folder]);
  const ended = finish(child);
  const page = "http://127.0.0.1:50631";
  try {
    let state;
    for (const end = Date.now() + 60_000; !state?.log?.length; ) {
      assert.ok(Date.now() < end, "the page did not start");
      await wait(200);
      state = await fetch(`${page}/state`).then((answer) => answer.json(), () => null);
    }
    assert.ok(state.isSimulated && state.bins.length === 10 && state.drivers.length === 2);
    assert.match(await (await fetch(page)).text(), /SIMULATED/);

    const control = (body, headers) => fetch(`${page}/control`, { method: "POST", body: JSON.stringify(body), headers });
    assert.equal((await control({ isPaused: true }, { Origin: "https://evil.example" })).status, 403);
    for (const wrong of [{ speed: 0 }, { speed: "fast" }, {}]) assert.equal((await control(wrong)).status, 400);
    assert.deepEqual(await (await control({ isPaused: true })).json(), { isPaused: true, speed: 60 });
    const now = async () => (await (await fetch(`${page}/state`)).json()).now;
    await wait(300);
    const at = await now();
    await wait(700);
    assert.equal(await now(), at);
    await control({ isPaused: false, speed: 600 });
    await wait(700);
    assert.ok((await now()) > at);
  } finally {
    child.kill();
    await ended;
  }
});
