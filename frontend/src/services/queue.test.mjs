// Actions without a connection: kept, sent later in the same order, and never lost or done twice.
import test from "node:test";
import assert from "node:assert/strict";
import { createQueue } from "./queue.js";

function setup() {
  const saved = {};
  const storage = { getItem: (key) => saved[key] ?? null, setItem: (key, value) => { saved[key] = value; }, removeItem: (key) => { delete saved[key]; } };
  const sent = [];
  const net = { problem: null };
  const send = async (action) => {
    if (net.problem) throw net.problem;
    sent.push(action);
    return { ok: true };
  };
  return { storage, sent, net, send, queue: createQueue({ storage, key: "D1", send }) };
}
const offline = Object.assign(new Error("offline"), { code: "offline" });

test("with a connection an action is sent at once, with its time and an ID", async () => {
  const { queue, sent } = setup();
  assert.deepEqual(await queue.run("collect", "B001", { latitude: 1 }), { ok: true });
  assert.deepEqual([sent[0].kind, sent[0].binId, sent[0].body.latitude, queue.list()], ["collect", "B001", 1, []]);
  assert.match(sent[0].id, /^[0-9a-f-]{36}$/);
  assert.ok(Date.now() - Date.parse(sent[0].at) < 1000);
});

test("without a connection it is kept, also after the page is loaded again, and sent later in order", async () => {
  const { queue, net, sent, storage, send } = setup();
  net.problem = offline;
  assert.deepEqual(await queue.run("collect", "B001", {}), { pending: true });
  assert.deepEqual(await queue.run("problem", "B002", { type: "blocked" }), { pending: true });
  const again = createQueue({ storage, key: "D1", send });
  assert.deepEqual(again.list().map((action) => action.binId), ["B001", "B002"]);
  assert.deepEqual(await again.sync(), { done: 0, refused: [] });
  net.problem = null;
  const { id, at } = again.list()[0];
  assert.deepEqual(await again.sync(), { done: 2, refused: [] });
  assert.deepEqual([sent.map((action) => action.binId), again.list()], [["B001", "B002"], []]);
  assert.deepEqual([sent[0].id, sent[0].at, sent[0].isLate], [id, at, true]);
});

test("a new action waits behind the older ones", async () => {
  const { queue, net, sent } = setup();
  net.problem = offline;
  await queue.run("collect", "B001", {});
  net.problem = null;
  await queue.run("collect", "B002", {});
  assert.deepEqual(sent.map((action) => action.binId), ["B001", "B002"]);
});

test("an action that the backend refuses leaves the queue, a broken backend or a lost login keeps it", async () => {
  const { queue, net } = setup();
  net.problem = offline;
  await queue.run("collect", "B001", {});
  for (const problem of [{ status: 500 }, { status: 401 }, { status: 429 }]) {
    net.problem = Object.assign(new Error("x"), problem);
    await queue.sync();
    assert.equal(queue.list().length, 1, JSON.stringify(problem));
  }
  net.problem = Object.assign(new Error("not your stop"), { status: 403 });
  assert.deepEqual(await queue.sync(), { done: 0, refused: [net.problem] }); // so the driver can be told
  assert.deepEqual(queue.list(), []);
});

test("a new action that is refused behind the older ones: the error is shown", async () => {
  const { storage, net } = setup();
  const send = async ({ binId }) => { if (net.problem) throw net.problem; if (binId === "B002") throw Object.assign(new Error("off duty"), { status: 409 }); };
  const queue = createQueue({ storage, key: "D1", send });
  net.problem = offline;
  await queue.run("collect", "B001", {});
  net.problem = null;
  await assert.rejects(queue.run("collect", "B002", {}), /off duty/);
  assert.deepEqual(queue.list(), []);
});

test("refused at once: the error is shown and nothing is kept", async () => {
  const { queue, net } = setup();
  net.problem = Object.assign(new Error("far"), { status: 409, code: "farAway" });
  await assert.rejects(queue.run("collect", "B001", {}), { code: "farAway" });
  assert.deepEqual(queue.list(), []);
});

test("it can be taken back while it waits, and two syncs at once send it once", async () => {
  const { queue, net, sent } = setup();
  net.problem = offline;
  await queue.run("collect", "B001", {});
  await queue.run("collect", "B002", {});
  queue.remove("B001");
  net.problem = null;
  await Promise.all([queue.sync(), queue.sync()]);
  assert.deepEqual(sent.map((action) => action.binId), ["B002"]);
});

test("a full storage is reported, not hidden", async () => {
  const { net, send } = setup();
  net.problem = offline;
  const storage = { getItem: () => null, setItem: () => { throw new Error("QuotaExceededError"); } };
  await assert.rejects(createQueue({ storage, key: "D1", send }).run("collect", "B001", {}), { code: "offline" });
});
