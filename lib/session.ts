import "server-only";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { prisma } from "./prisma";
import { randomToken, sha256 } from "./auth-crypto";
import { deviceLabel } from "./security";
import type { Role, User } from "./types";

/**
 * Server-side sessions (OWASP Session Management Cheat Sheet):
 * - the cookie carries a 256-bit random token; the database stores only its SHA-256, so a leaked table can't be replayed;
 * - a new token on every login (no session fixation), absolute lifetime of 30 days and 7 days idle timeout;
 * - revoked on logout, password change, suspension and account deletion;
 * - two-factor: after the password, a session is "pending" (10 minutes, grants nothing but the two-factor page) and is
 *   replaced by a new full session once the code is checked. Admins never get a full session without two-factor;
 * - cookie is HttpOnly, SameSite=Lax and, in production, Secure with the __Host- prefix (no Domain, Path=/).
 */
const PROD = process.env.NODE_ENV === "production";
const COOKIE = PROD ? "__Host-tc_session" : "tc_session";
const ABSOLUTE_MS = 30 * 864e5;
const IDLE_MS = 7 * 864e5;
const TOUCH_MS = 60 * 60_000; // refresh lastSeenAt at most hourly, not on every request
const PENDING_MS = 10 * 60_000;

async function tokenFromCookie() {
  return (await cookies()).get(COOKIE)?.value ?? null;
}

/** The browser's session row, valid and for an active user, whether or not two-factor is done. Cached per request. */
const sessionRow = cache(async () => {
  const token = await tokenFromCookie();
  if (!token || token.length > 100) return null;
  const s = await prisma.session.findUnique({ where: { tokenHash: sha256(token) }, include: { user: true } });
  const now = Date.now();
  if (!s || s.expiresAt.getTime() <= now || now - s.lastSeenAt.getTime() > IDLE_MS) {
    if (s) await prisma.session.delete({ where: { id: s.id } }).catch(() => {});
    return null;
  }
  if (s.user.status !== "active") return null;
  return s;
});

/** A fully signed-in session. Pending two-factor sessions, and admins without two-factor, don't count. */
export const currentSession = cache(async () => {
  const s = await sessionRow();
  if (!s || s.mfaPending || (s.user.role === "admin" && !s.user.totpEnabledAt)) return null;
  if (Date.now() - s.lastSeenAt.getTime() > TOUCH_MS) await prisma.session.update({ where: { id: s.id }, data: { lastSeenAt: new Date() } }).catch(() => {});
  return s;
});

/** The session waiting for its second factor, if this browser has one. */
export const pendingSession = cache(async () => {
  const s = await sessionRow();
  return s?.mfaPending ? s : null;
});

export const currentUser = cache(async (): Promise<User | null> => (await currentSession())?.user ?? null);

export async function requireUser(roles?: Role | Role[], next = "/"): Promise<User> {
  const u = await currentUser();
  if (!u) redirect(`/login?next=${encodeURIComponent(next)}`);
  const allowed = roles ? (Array.isArray(roles) ? roles : [roles]) : null;
  if (allowed && !allowed.includes(u.role)) redirect(homeFor(u.role));
  return u;
}

export function homeFor(role: Role) {
  return role === "admin" ? "/admin" : role === "trade" ? "/pro" : "/account";
}

/**
 * Start a fresh session for the user. Any session the browser already had is revoked first, so the token changes at
 * every step up in privilege (password → two-factor → full), which prevents session fixation.
 */
export async function startSession(userId: string, { mfaPending = false } = {}) {
  const jar = await cookies();
  const old = jar.get(COOKIE)?.value;
  if (old) await prisma.session.deleteMany({ where: { tokenHash: sha256(old) } });
  const token = randomToken();
  const expiresAt = new Date(Date.now() + (mfaPending ? PENDING_MS : ABSOLUTE_MS));
  await prisma.session.create({ data: { tokenHash: sha256(token), userId, expiresAt, mfaPending, device: deviceLabel((await headers()).get("user-agent")) } });
  jar.set(COOKIE, token, { httpOnly: true, sameSite: "lax", secure: PROD, path: "/", expires: expiresAt, priority: "high" });
}

/** Log out this browser: the session is deleted server-side, not just the cookie. */
export async function endSession() {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) await prisma.session.deleteMany({ where: { tokenHash: sha256(token) } });
  jar.delete(COOKIE);
}

/** Revoke every session for a user, optionally keeping the current browser signed in. */
export async function revokeSessions(userId: string, keepCurrent = false) {
  const current = keepCurrent ? await currentSession() : null;
  const { count } = await prisma.session.deleteMany({ where: { userId, ...(current ? { id: { not: current.id } } : {}) } });
  return count;
}
