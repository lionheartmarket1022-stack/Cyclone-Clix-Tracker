import bcrypt from "bcryptjs";
import { query } from "./db.js";
import { env } from "./env.js";
import { HttpError, parseCookies, serializeCookie, isSecureRequest } from "./http.js";
import { hmacHex, hmacSign, safeEqual } from "./sign.js";

const SESSION_COOKIE = "cct_session";
const SESSION_SECONDS = 60 * 60 * 24 * 14;
const RATE_LIMIT = 8;

let dummyHash = "";
let dummyRounds = 0;

function rounds() {
  const n = Number(env("BCRYPT_ROUNDS") || 10);
  if (!Number.isInteger(n) || n < 4 || n > 15) return 10;
  return n;
}

async function placeholderHash() {
  const cost = rounds();
  if (!dummyHash || dummyRounds !== cost) {
    dummyHash = await bcrypt.hash("not-a-real-password", cost);
    dummyRounds = cost;
  }
  return dummyHash;
}

export async function seedAdmin() {
  const existing = await query("SELECT count(*)::int AS n FROM users");
  if (existing[0].n > 0) return { created: false };
  const email = env("ADMIN_EMAIL").trim().toLowerCase();
  const password = env("ADMIN_PASSWORD");
  const preset = env("ADMIN_PASSWORD_HASH");
  if (!email || (!password && !preset)) return { created: false };
  const passwordHash = preset || (await bcrypt.hash(password, rounds()));
  await query(
    "INSERT INTO users (email, password_hash) VALUES ($1, $2) ON CONFLICT (email) DO NOTHING",
    [email, passwordHash],
  );
  return { created: true };
}

async function ipKey(ip) {
  const secret = env("IP_HASH_SECRET") || env("SESSION_SECRET");
  if (!secret) throw new Error("IP_HASH_SECRET is not set");
  return hmacHex(secret, ip || "unknown");
}

export async function login({ email, password, ip }) {
  const key = await ipKey(ip);
  await query("DELETE FROM login_attempts WHERE ts < now() - interval '2 days'");
  const recent = await query(
    `SELECT count(*)::int AS n
     FROM login_attempts
     WHERE ip_hash = $1 AND succeeded = false AND ts > now() - interval '15 minutes'`,
    [key],
  );
  if (recent[0].n >= RATE_LIMIT) {
    throw new HttpError(429, "Too many attempts. Try again later.");
  }

  await seedAdmin();
  const normalized = String(email || "").trim().toLowerCase();
  const rows = await query("SELECT id, email, password_hash FROM users WHERE email = $1", [normalized]);
  const user = rows[0];
  const ok = await bcrypt.compare(String(password || ""), user ? user.password_hash : await placeholderHash());
  await query("INSERT INTO login_attempts (ip_hash, succeeded) VALUES ($1, $2)", [key, Boolean(user) && ok]);
  if (!user || !ok) throw new HttpError(401, "Invalid email or password.");

  const session = await createSession(user.id);
  await query("UPDATE users SET last_login_at = now() WHERE id = $1", [user.id]);
  return { email: user.email, csrf: session.csrf, cookieValue: session.cookieValue };
}

async function createSession(userId) {
  const csrf = await hmacSign(env("SESSION_SECRET") || "missing", crypto.randomUUID());
  const rows = await query(
    `INSERT INTO sessions (user_id, csrf_token, expires_at)
     VALUES ($1, $2, now() + interval '14 days')
     RETURNING id`,
    [userId, csrf],
  );
  const id = rows[0].id;
  const secret = env("SESSION_SECRET");
  if (!secret) throw new Error("SESSION_SECRET is not set");
  const sig = await hmacSign(secret, id);
  return { csrf, cookieValue: `${id}.${sig}` };
}

export function sessionCookie(cookieValue, req) {
  return serializeCookie(SESSION_COOKIE, cookieValue, {
    maxAge: SESSION_SECONDS,
    secure: isSecureRequest(req),
    httpOnly: true,
  });
}

export function clearSessionCookie(req) {
  return serializeCookie(SESSION_COOKIE, "", {
    maxAge: 0,
    secure: isSecureRequest(req),
    httpOnly: true,
  });
}

export async function readSession(req) {
  const raw = parseCookies(req)[SESSION_COOKIE];
  if (!raw) return null;
  const match = String(raw).match(/^([0-9a-f-]{36})\.([A-Za-z0-9_-]{20,})$/i);
  if (!match) return null;
  const secret = env("SESSION_SECRET");
  if (!secret) return null;
  const expected = await hmacSign(secret, match[1]);
  if (!safeEqual(match[2], expected)) return null;
  const rows = await query(
    `SELECT s.id, s.user_id, s.csrf_token, s.expires_at, u.email
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.id = $1 AND s.expires_at > now()`,
    [match[1]],
  );
  const session = rows[0];
  if (!session) return null;
  await query(
    `UPDATE sessions
     SET expires_at = now() + interval '14 days'
     WHERE id = $1 AND expires_at < now() + interval '13 days'`,
    [session.id],
  );
  return session;
}

export async function requireSession(req) {
  const session = await readSession(req);
  if (!session) throw new HttpError(401, "Sign in required.");
  return session;
}

export function requireCsrf(req, session) {
  const header = req.headers.get("x-csrf-token") || "";
  if (!header || !safeEqual(header, session.csrf_token)) {
    throw new HttpError(403, "Invalid CSRF token.");
  }
}

export async function logout(req) {
  const session = await readSession(req);
  if (session) await query("DELETE FROM sessions WHERE id = $1", [session.id]);
}

export async function changePassword({ userId, currentPassword, newPassword }) {
  const next = String(newPassword || "");
  if (next.length < 8 || next.length > 200) {
    throw new HttpError(400, "New password must be at least 8 characters.");
  }
  const rows = await query("SELECT password_hash FROM users WHERE id = $1", [userId]);
  if (!rows[0]) throw new HttpError(401, "Sign in required.");
  const ok = await bcrypt.compare(String(currentPassword || ""), rows[0].password_hash);
  if (!ok) throw new HttpError(400, "Current password is incorrect.");
  const passwordHash = await bcrypt.hash(next, rounds());
  await query("UPDATE users SET password_hash = $1 WHERE id = $2", [passwordHash, userId]);
}
