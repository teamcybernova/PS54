// Accounts, passwords and login sessions.
import crypto from "node:crypto";
import { promisify } from "node:util";
import { db, inTransaction } from "../database/db.js";
import { SESSION_HOURS, LOGIN_MAX_TRIES, LOGIN_MAX_TRIES_PER_ADDRESS, LOGIN_WAIT_MINUTES } from "../config.js";
import { AppError } from "../middleware/errorHandler.js";

const scrypt = promisify(crypto.scrypt);
const COST = { N: 2 ** 14, r: 8, p: 5 };
const now = () => new Date().toISOString();

// ---- Passwords ----

// Saved as "N:r:p:salt:hash", so the cost can be raised later without breaking old passwords.
export async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = await scrypt(password, salt, 32, COST);
  return [COST.N, COST.r, COST.p, salt.toString("hex"), hash.toString("hex")].join(":");
}

async function isPassword(password, saved) {
  const [N, r, p, salt, hash] = saved.split(":");
  const wanted = Buffer.from(hash, "hex");
  const found = await scrypt(password, Buffer.from(salt, "hex"), wanted.length, { N: +N, r: +r, p: +p });
  return crypto.timingSafeEqual(found, wanted);
}

// An unknown username is checked against this, so it takes as long as a wrong password
// and nobody can find out which usernames exist.
const nobodysPassword = hashPassword(crypto.randomBytes(16).toString("hex"));

export function checkUsername(username) {
  if (typeof username !== "string" || !/^[A-Za-z0-9._-]{3,30}$/.test(username)) {
    throw new AppError(400, "Use 3 to 30 letters, numbers, dots or dashes for the username.", undefined, "badUsername");
  }
  return username;
}

export function checkNewPassword(password) {
  if (typeof password !== "string" || password.length < 8 || password.length > 128) {
    throw new AppError(400, "The password must have 8 to 128 characters.", undefined, "badPassword");
  }
  return password;
}

// ---- Accounts ----

// Creates the account of a driver, or changes it. Leave out what should stay the same.
// passwordHash comes from hashPassword, which must be finished before a transaction starts.
export function saveDriverAccount(driverId, { username, passwordHash }) {
  const old = db.prepare("SELECT * FROM users WHERE driverId = ?").get(driverId);
  if (!old && !passwordHash) throw new AppError(400, "Enter a password for the new login.", undefined, "badPassword");
  if (!old && !username) throw new AppError(400, "Enter a username for the new login.", undefined, "badUsername");
  if (username) {
    const holder = db.prepare("SELECT id FROM users WHERE username = ?").get(username);
    if (holder && holder.id !== old?.id) throw new AppError(409, "This username is already used.", undefined, "usernameUsed");
  }
  if (!old) {
    db.prepare("INSERT INTO users (username, passwordHash, role, driverId, createdAt) VALUES (?, ?, 'driver', ?, ?)")
      .run(username, passwordHash, driverId, now());
    return;
  }
  db.prepare("UPDATE users SET username = ?, passwordHash = ? WHERE id = ?")
    .run(username ?? old.username, passwordHash ?? old.passwordHash, old.id);
  if (passwordHash) db.prepare("DELETE FROM sessions WHERE userId = ?").run(old.id); // a new password logs everyone out
}

export const hasHandler = () => Boolean(db.prepare("SELECT 1 FROM users WHERE role = 'handler'").get());

// Used only by scripts/create-handler.js. An existing handler gets the new password.
export async function saveHandler(username, password) {
  checkUsername(username);
  const passwordHash = await hashPassword(checkNewPassword(password));
  return inTransaction(() => {
    const old = db.prepare("SELECT id, role FROM users WHERE username = ?").get(username);
    if (old?.role === "driver") throw new AppError(409, "A driver already uses this username.", undefined, "usernameUsed");
    if (!old) {
      db.prepare("INSERT INTO users (username, passwordHash, role, createdAt) VALUES (?, ?, 'handler', ?)")
        .run(username, passwordHash, now());
      return "created";
    }
    db.prepare("UPDATE users SET passwordHash = ? WHERE id = ?").run(passwordHash, old.id);
    db.prepare("DELETE FROM sessions WHERE userId = ?").run(old.id);
    return "updated";
  });
}

// ---- Limit on wrong passwords ----

const tries = new Map(); // key -> { count, until }

function countTry(key, max) {
  const found = tries.get(key);
  const entry = found && found.until > Date.now() ? found : { count: 0, until: Date.now() + LOGIN_WAIT_MINUTES * 60_000 };
  if (entry.count >= max) {
    throw new AppError(429, `Too many wrong passwords. Try again in ${LOGIN_WAIT_MINUTES} minutes.`, undefined, "tooManyTries");
  }
  entry.count += 1;
  tries.set(key, entry);
  return entry;
}

export function removeOldLogins() {
  for (const [key, entry] of tries) if (entry.until <= Date.now()) tries.delete(key);
  db.prepare("DELETE FROM sessions WHERE expiresAt < ?").run(now());
}

// ---- Sessions ----

const hashToken = (token) => crypto.createHash("sha256").update(token).digest("hex");

// Returns the secret text for the cookie.
export async function login({ username, password, role }, address) {
  const wrong = new AppError(401, "Wrong username, password or login type.", undefined, "wrongLogin");
  if (typeof username !== "string" || typeof password !== "string" || password.length > 128) throw wrong;

  // Counted before the password is checked, so many requests at once cannot get past the limit.
  const fromAddress = countTry(address, LOGIN_MAX_TRIES_PER_ADDRESS);
  const key = `${address} ${username.trim().toLowerCase().slice(0, 40)}`;
  countTry(key, LOGIN_MAX_TRIES);

  const user = db.prepare("SELECT * FROM users WHERE username = ?").get(username.trim());
  const correct = await isPassword(password, user?.passwordHash ?? (await nobodysPassword));
  if (!user || !correct || user.role !== role) throw wrong;

  fromAddress.count -= 1;
  tries.delete(key);
  const token = crypto.randomBytes(32).toString("base64url");
  db.prepare("INSERT INTO sessions (tokenHash, userId, expiresAt) VALUES (?, ?, ?)")
    .run(hashToken(token), user.id, new Date(Date.now() + SESSION_HOURS * 3_600_000).toISOString());
  return token;
}

export const logout = (token) => db.prepare("DELETE FROM sessions WHERE tokenHash = ?").run(hashToken(token));

// The person behind a cookie, or null. The role is always read from the database.
export function findUser(token) {
  return db.prepare(
    `SELECT users.username, users.role, users.driverId, COALESCE(drivers.name, users.username) AS name
     FROM sessions JOIN users ON users.id = sessions.userId LEFT JOIN drivers ON drivers.id = users.driverId
     WHERE sessions.tokenHash = ? AND sessions.expiresAt > ?`
  ).get(hashToken(token), now()) ?? null;
}
