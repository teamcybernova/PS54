// Who is asking, and are they allowed to? Every API call passes through here.
import { findUser } from "../services/authService.js";
import { ALLOWED_ORIGINS } from "../config.js";
import { AppError } from "./errorHandler.js";

export const COOKIE = "session";

export function readToken(req) {
  const pairs = (req.headers.cookie ?? "").split(";").map((pair) => pair.trim().split("="));
  return pairs.find(([name]) => name === COOKIE)?.[1] ?? null;
}

// Another website must not be able to change anything with the visitor's cookie.
// Browsers always send Origin with such a request. Programs without a browser do not.
export function checkOrigin(req, res, next) {
  const { origin } = req.headers;
  if (!origin || ["GET", "HEAD", "OPTIONS"].includes(req.method) || ALLOWED_ORIGINS.includes(origin)) return next();
  // The website itself, also when a phone opens it at the laptop's own address.
  if (URL.canParse(origin) && new URL(origin).host === req.host) return next();
  throw new AppError(403, "This website may not use the API.");
}

export function addUser(req, res, next) {
  const token = readToken(req);
  req.user = token ? findUser(token) : null;
  next();
}

export const allow = (...roles) => (req, res, next) => {
  if (!req.user) throw new AppError(401, "Log in first.", undefined, "loginNeeded");
  if (!roles.includes(req.user.role)) throw new AppError(403, "Your login may not do this.", undefined, "notAllowed");
  next();
};
