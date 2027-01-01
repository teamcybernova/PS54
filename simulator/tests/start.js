// Starts a simulation in its own process, as somebody does it in a terminal.
import { spawn } from "node:child_process";
import path from "node:path";

export const root = path.join(import.meta.dirname, "..", "..");

export const start = (port, args, env = {}) =>
  spawn(process.execPath, ["--disable-warning=ExperimentalWarning", "simulator/run.js", "--port", String(port), "--page-port", String(port + 1), ...args], { cwd: root, env: { ...process.env, NODE_TEST_CONTEXT: "", ...env } });

// Waits for its end. Returns { code, text }.
export function finish(child) {
  let text = "";
  for (const stream of [child.stdout, child.stderr]) stream.on("data", (part) => { text += part; });
  return new Promise((resolve) => child.once("exit", (code) => resolve({ code, text })));
}
