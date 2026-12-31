import * as auth from "../services/authService.js";
import { COOKIE, readToken } from "../middleware/auth.js";
import { SESSION_HOURS } from "../config.js";

// httpOnly: scripts on the page cannot read the cookie. secure: only on https addresses,
// because the project also runs on plain http inside a local network.
const cookieOptions = (req) => ({ httpOnly: true, sameSite: "strict", secure: req.secure, path: "/api" });

export async function login(req, res) {
  const token = await auth.login(req.body ?? {}, req.ip);
  const old = readToken(req);
  if (old) auth.logout(old);
  res.cookie(COOKIE, token, { ...cookieOptions(req), maxAge: SESSION_HOURS * 3_600_000 });
  res.json({ user: auth.findUser(token) });
}

export function logout(req, res) {
  const token = readToken(req);
  if (token) auth.logout(token);
  res.clearCookie(COOKIE, cookieOptions(req));
  res.json({ user: null });
}

export const me = (req, res) => res.json({ user: req.user });
