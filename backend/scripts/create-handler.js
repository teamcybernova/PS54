// Creates the first handler (admin) login, or gives an existing handler a new password.
//   npm run setup
// Without a keyboard (for example on a server), set HANDLER_USERNAME and HANDLER_PASSWORD.
// start.bat adds --if-missing: then nothing is asked when a handler already exists.
import readline from "node:readline";
import { Writable } from "node:stream";
import { hasHandler, saveHandler } from "../services/authService.js";

if (process.argv.includes("--if-missing") && hasHandler()) process.exit(0);

let hidden = false; // true while a password is typed, so it is not shown
const output = new Writable({
  write(chunk, encoding, done) {
    if (!hidden) process.stdout.write(chunk, encoding);
    done();
  },
});

function ask(rl, question, hide = false) {
  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      hidden = false;
      if (hide) process.stdout.write("\n");
      resolve(answer);
    });
    hidden = hide;
  });
}

async function askForLogin() {
  const rl = readline.createInterface({ input: process.stdin, output, terminal: true });
  rl.on("SIGINT", () => process.exit(1));
  try {
    console.log("Create the handler (admin) login for CivicLoop.");
    const username = (await ask(rl, "Username (3 to 30 letters, numbers, dots or dashes): ")).trim();
    const password = await ask(rl, "Password (8 characters or more, not shown): ", true);
    if (password !== (await ask(rl, "The same password again: ", true))) throw new Error("The two passwords are different.");
    return [username, password];
  } finally {
    rl.close();
  }
}

try {
  const { HANDLER_USERNAME, HANDLER_PASSWORD } = process.env;
  if (!HANDLER_PASSWORD && !process.stdin.isTTY) throw new Error("Set HANDLER_USERNAME and HANDLER_PASSWORD, or run this in a terminal.");
  const [username, password] = HANDLER_PASSWORD ? [HANDLER_USERNAME, HANDLER_PASSWORD] : await askForLogin();
  const result = await saveHandler(username, password);
  console.log(result === "created" ? `Handler "${username}" was created.` : `Handler "${username}" has a new password.`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
