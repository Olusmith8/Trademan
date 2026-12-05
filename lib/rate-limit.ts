import "server-only";
import { prisma } from "./prisma";
import { sha256 } from "./auth-crypto";

/**
 * Fixed-window rate limiting stored in Postgres, so limits hold across server instances and restarts
 * (OWASP Authentication Cheat Sheet: throttle login, sign-up and other abusable actions).
 * One atomic upsert per check: no read-then-write race. Keys are hashed, so emails and IPs aren't stored in clear.
 */
export const RULES = {
  loginAccount: { limit: 8, windowSec: 15 * 60 },   // per email: stops password guessing against one account
  loginIp: { limit: 40, windowSec: 15 * 60 },       // per IP: stops spraying many accounts from one source
  register: { limit: 5, windowSec: 60 * 60 },       // per IP: sign-ups, incl. sign-up while posting a job
  password: { limit: 5, windowSec: 15 * 60 },       // per user: current-password checks (change password, email, delete)
  message: { limit: 30, windowSec: 60 },            // per user: chat flooding
  quote: { limit: 20, windowSec: 60 * 60 },         // per user
  postJob: { limit: 10, windowSec: 60 * 60 },       // per user
  photos: { limit: 20, windowSec: 60 * 60 },        // per user: adding photos to a job (each upload runs OCR)
  export: { limit: 5, windowSec: 60 * 60 },         // per user: data downloads
  resetRequestIp: { limit: 10, windowSec: 60 * 60 },   // per IP: "forgot password" requests
  resetRequestEmail: { limit: 3, windowSec: 60 * 60 }, // per address: stops someone flooding a victim's inbox
  resetSubmit: { limit: 10, windowSec: 15 * 60 },     // per IP: setting a new password from a link
  verifyEmail: { limit: 3, windowSec: 60 * 60 },    // per user: "resend confirmation email" (stops mail bombing)
  mfa: { limit: 5, windowSec: 15 * 60 },            // per user: two-factor codes (a 6-digit code must not be guessable)
} as const;
export type RuleName = keyof typeof RULES;

export class RateLimitError extends Error {
  constructor(public retryAfterSec: number) {
    super(`Too many attempts. Please wait ${retryAfterSec >= 120 ? `${Math.ceil(retryAfterSec / 60)} minutes` : `${retryAfterSec} seconds`} and try again.`);
  }
}

/** Count one attempt. Throws RateLimitError once the window's limit is passed. */
export async function hit(rule: RuleName, subject: string) {
  const { limit, windowSec } = RULES[rule];
  const key = sha256(`${rule}:${subject.toLowerCase()}`);
  const rows = await prisma.$queryRaw<{ count: number; resetAt: Date }[]>`
    INSERT INTO "RateLimit" ("key", "count", "resetAt")
    VALUES (${key}, 1, (NOW() AT TIME ZONE 'UTC') + (${windowSec}::int * INTERVAL '1 second'))
    ON CONFLICT ("key") DO UPDATE SET
      "count"   = CASE WHEN "RateLimit"."resetAt" <= (NOW() AT TIME ZONE 'UTC') THEN 1 ELSE "RateLimit"."count" + 1 END,
      "resetAt" = CASE WHEN "RateLimit"."resetAt" <= (NOW() AT TIME ZONE 'UTC') THEN (NOW() AT TIME ZONE 'UTC') + (${windowSec}::int * INTERVAL '1 second') ELSE "RateLimit"."resetAt" END
    RETURNING "count", "resetAt"`;
  const row = rows[0];
  if (row && row.count > limit) throw new RateLimitError(Math.max(1, Math.ceil((row.resetAt.getTime() - Date.now()) / 1000)));
}

/** Clear a counter, e.g. the per-account login counter after a successful login. */
export async function reset(rule: RuleName, subject: string) {
  await prisma.rateLimit.deleteMany({ where: { key: sha256(`${rule}:${subject.toLowerCase()}`) } });
}
