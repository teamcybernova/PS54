// The queue of one driver (queue.js), kept up to date on the screen.
import { useEffect, useMemo, useState } from "react";
import * as api from "./api.js";
import { createQueue } from "./queue.js";

const TRY_EVERY = 10_000; // milliseconds

// The driver could not be asked while offline, so a late collection counts as confirmed.
// If GPS was far away, the handler decides.
const send = ({ id: actionId, kind, binId, body, at, isLate }) => {
  const details = { ...body, actionId, at };
  if (kind === "collect") return api.collectStop(binId, { ...details, confirmed: body.confirmed || isLate });
  if (kind === "problem") return api.reportProblem(binId, details);
  if (kind === "stop") return api.cantContinue(details);
  return api.unload(details);
};

// Returns { pending, act(kind, binId, body), takeBack(binId) }. onSynced(done, refused) is
// called after late actions were sent.
export function usePending(driverId, onSynced) {
  const queue = useMemo(() => createQueue({ storage: localStorage, key: driverId, send }), [driverId]);
  const [pending, setPending] = useState(() => queue.list());

  useEffect(() => {
    const sync = async () => {
      if (queue.list().length === 0) return;
      const { done, refused } = await queue.sync();
      setPending(queue.list());
      if (done > 0 || refused.length > 0) onSynced(done, refused);
    };
    sync();
    const timer = setInterval(sync, TRY_EVERY);
    window.addEventListener("online", sync);
    return () => { clearInterval(timer); window.removeEventListener("online", sync); };
  }, [queue, onSynced]);

  return {
    pending,
    act: (kind, binId, body) => queue.run(kind, binId, body).finally(() => setPending(queue.list())),
    takeBack: (binId) => { queue.remove(binId); setPending(queue.list()); },
  };
}
