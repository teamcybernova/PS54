// Buttons that a driver presses without a connection. Each action is saved on the phone with its
// time and sent later, in the same order. The ID lets the backend notice when one arrives twice.
// send({ id, kind, binId, body, at, isLate }) does the request. Its errors have a code or a status.

const canTryAgain = ({ code, status }) => code === "offline" || status >= 500 || status === 401 || status === 429;

// crypto.randomUUID is missing on a phone that opens the website without https.
function newId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})/, "$1-$2-$3-$4-");
}

export function createQueue({ storage, key, send }) {
  const name = `pendingActions:${key}`;
  const list = () => JSON.parse(storage.getItem(name) ?? "[]");
  const save = (actions) => storage.setItem(name, JSON.stringify(actions));
  let syncing = null;

  // Sends what waits. Returns how many are done, and the errors of the ones that were refused.
  async function sendAll() {
    let done = 0;
    const refused = [];
    for (let [action] = list(); action; [action] = list()) {
      try {
        await send({ ...action, isLate: true });
        done++;
      } catch (error) {
        if (canTryAgain(error)) break; // later
        refused.push(Object.assign(error, { actionId: action.id })); // trying again would not help
      }
      save(list().filter((item) => item.id !== action.id));
    }
    return { done, refused };
  }

  const queue = {
    list,
    remove: (binId) => save(list().filter((action) => action.binId !== binId)),
    // Two at the same time would send everything twice.
    sync: () => (syncing ??= sendAll().finally(() => { syncing = null; })),

    // Returns the answer, or { pending: true } if it must wait.
    async run(kind, binId, body) {
      const action = { id: newId(), kind, binId, body, at: new Date().toISOString() };
      const keep = (error) => {
        try {
          save([...list(), action]);
        } catch {
          throw error; // the storage of the phone is full
        }
      };
      if (list().length > 0) {
        keep(new Error("full"));
        const { refused } = await queue.sync();
        const problem = refused.find((error) => error.actionId === action.id);
        if (problem) throw problem;
        return list().some((item) => item.id === action.id) ? { pending: true } : {};
      }
      try {
        return await send(action);
      } catch (error) {
        if (error.code !== "offline") throw error;
        keep(error);
        return { pending: true };
      }
    },
  };
  return queue;
}
