import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";
import bcrypt from "bcryptjs";
import { store, DataError, type User } from "@/lib/data";

export const SESSION_COOKIE = "wedding_session";
const SESSION_SECONDS = 60 * 60 * 12;
const transientSecret = randomBytes(48).toString("base64url");

function secret() {
  const value = process.env.SESSION_SECRET;
  if (value && value.length >= 32) return value;
  if (process.env.NODE_ENV === "production") throw new Error("SESSION_SECRET must contain at least 32 characters in production.");
  return transientSecret;
}

function configuredOrigin() {
  const value = process.env.APP_ORIGIN;
  if (!value) {
    if (process.env.NODE_ENV === "production") throw new Error("APP_ORIGIN must be configured in production.");
    return undefined;
  }
  let parsed: URL;
  try { parsed = new URL(value); } catch { throw new Error("APP_ORIGIN must be an exact HTTP or HTTPS origin."); }
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname);
  if (parsed.origin !== value || !["http:", "https:"].includes(parsed.protocol)) throw new Error("APP_ORIGIN must be an exact HTTP or HTTPS origin without a path or trailing slash.");
  if (process.env.NODE_ENV === "production" && parsed.protocol !== "https:" && !loopback) throw new Error("APP_ORIGIN must use HTTPS in production, except for local loopback testing.");
  return parsed.origin;
}

export function assertSessionConfiguration() { secret(); configuredOrigin(); }

export function safeUser(user: User) {
  return { id: user.id, username: user.username, name: user.name, role: user.role, entrance: user.entrance, active: user.active, createdAt: user.createdAt, email: user.email || "" };
}

export function accountCodeHash(purpose: string, id: string, code: string) {
  return createHmac("sha256", secret()).update(`${purpose}:${id}:${code}`).digest("hex");
}

export function signSession(user: User, now = Date.now()) {
  const payload = Buffer.from(JSON.stringify({ sub: user.id, version: user.sessionVersion, exp: Math.floor(now / 1000) + SESSION_SECONDS })).toString("base64url");
  return `${payload}.${createHmac("sha256", secret()).update(payload).digest("base64url")}`;
}

export function verifySession(token: string | undefined, now = Date.now()): { sub: string; version: number; exp: number } | null {
  if (!token || token.length > 2048) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [payload, signature] = parts;
  const expected = createHmac("sha256", secret()).update(payload).digest();
  let actual: Buffer;
  try { actual = Buffer.from(signature, "base64url"); } catch { return null; }
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;
  try {
    const parsed: unknown = JSON.parse(Buffer.from(payload, "base64url").toString());
    if (!parsed || typeof parsed !== "object") return null;
    const value = parsed as Record<string, unknown>;
    if (typeof value.sub !== "string" || typeof value.version !== "number" || typeof value.exp !== "number" || value.exp <= now / 1000) return null;
    return { sub: value.sub, version: value.version, exp: value.exp };
  } catch { return null; }
}

export function cookieValue(request: Request) {
  const match = request.headers.get("cookie")?.split(";").map((value) => value.trim()).find((value) => value.startsWith(`${SESSION_COOKIE}=`));
  return match?.slice(SESSION_COOKIE.length + 1);
}

export async function requireUser(request: Request, adminOnly = false) {
  const session = verifySession(cookieValue(request));
  if (!session) throw new DataError("UNAUTHORIZED", "Please sign in to continue.", 401);
  const db = await store.read();
  const user = db.users.find((item) => item.id === session.sub);
  if (!user?.active || user.sessionVersion !== session.version) throw new DataError("UNAUTHORIZED", "Your session has ended. Please sign in again.", 401);
  if (adminOnly && user.role !== "admin") throw new DataError("FORBIDDEN", "Administrator access is required.", 403);
  return user;
}

export function sessionCookie(token: string, clear = false) {
  return `${SESSION_COOKIE}=${clear ? "" : token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${clear ? 0 : SESSION_SECONDS}${process.env.NODE_ENV === "production" ? "; Secure" : ""}`;
}

export function checkOrigin(request: Request) {
  const origin = request.headers.get("origin");
  const allowedOrigin = configuredOrigin() || new URL(request.url).origin;
  if (!origin || origin !== allowedOrigin) throw new DataError("CSRF_REJECTED", "Request origin could not be verified. Refresh the page and try again.", 403);
}

type Limit = { count: number; reset: number };
const limits = new Map<string, Limit>();
export function rateLimit(key: string, maximum: number, durationMs = 60_000) {
  const now = Date.now();
  if (limits.size > 10_000) for (const [entry, limit] of limits) if (limit.reset <= now) limits.delete(entry);
  const current = limits.get(key);
  if (!current || current.reset <= now) { limits.set(key, { count: 1, reset: now + durationMs }); return; }
  if (current.count >= maximum) throw new DataError("RATE_LIMITED", "Too many attempts. Please wait a moment and try again.", 429);
  current.count += 1;
}

// Nginx must overwrite this header and the application port must stay private.
// Direct deployments deliberately ignore caller-supplied proxy headers.
export function clientAddress(request: Request) {
  if (process.env.TRUST_PROXY !== "true") return "local";
  const candidate = request.headers.get("x-real-ip") || "";
  return isIP(candidate) ? candidate : "local";
}

export function actorFor(user: User, request: Request) {
  return { id: user.id, role: user.role, sessionVersion: user.sessionVersion, ipAddress: clientAddress(request), userAgent: request.headers.get("user-agent")?.slice(0, 300) };
}

export async function hashPassword(password: string) { return bcrypt.hash(password, 12); }
export async function verifyPassword(password: string, hash: string) { return bcrypt.compare(password, hash); }

// A random dummy hash gives unknown users the same expensive password check.
const dummyHash = bcrypt.hash(randomBytes(32).toString("hex"), 12);
export async function verifyLoginPassword(password: string, user?: User) {
  return verifyPassword(password, user?.passwordHash || await dummyHash);
}
