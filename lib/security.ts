/**
 * Small, dependency-free security helpers shared by server actions, the domain layer and tests.
 */

/**
 * Only allow redirects to a path on this site (OWASP Unvalidated Redirects). Rejects absolute URLs,
 * protocol-relative "//evil.com", backslash tricks ("/\\evil.com") and control characters.
 */
export function safeRedirectPath(target: string | null | undefined, fallback = "/") {
  const t = (target ?? "").trim();
  if (!t.startsWith("/") || t.startsWith("//") || t.startsWith("/\\") || /[\u0000-\u001f\u007f]/.test(t)) return fallback;
  try {
    const u = new URL(t, "http://local.invalid");
    if (u.origin !== "http://local.invalid") return fallback;
    return u.pathname + u.search + u.hash;
  } catch {
    return fallback;
  }
}

/**
 * Client IP for rate limiting. Behind a proxy/CDN (Vercel, Cloudflare, nginx) the left-most X-Forwarded-For entry is
 * the client as seen by the first trusted proxy. Set TRUST_PROXY=false when the app is exposed directly, so a client
 * can't pick its own rate-limit bucket by sending the header.
 */
export function clientIp(h: Headers) {
  if (process.env.TRUST_PROXY !== "false") {
    const xff = h.get("x-forwarded-for")?.split(",")[0]?.trim();
    if (xff) return xff;
    const real = h.get("x-real-ip")?.trim();
    if (real) return real;
  }
  return "unknown";
}

/** Coarse device label for the signed-in devices list: browser + OS only, never the raw user agent. */
export function deviceLabel(ua: string | null) {
  if (!ua) return "Unknown device";
  const browser = /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const os = /iPhone|iPad/.test(ua) ? "iOS" : /Android/.test(ua) ? "Android" : /Mac OS X/.test(ua) ? "macOS" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "";
  return os ? `${browser} on ${os}` : browser;
}

// ---------- passwords (OWASP ASVS 2.1 / NCSC guidance: length over complexity, block common choices) ----------
export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 128;

/** The most common breached passwords and obvious site-specific choices. Not exhaustive: production should also
 *  check Have I Been Pwned's k-anonymity range API. */
const COMMON = new Set([
  "password", "password1", "password12", "password123", "password1234", "passw0rd", "p@ssw0rd", "p@ssword", "qwerty", "qwerty123", "qwertyuiop",
  "123456", "1234567", "12345678", "123456789", "1234567890", "12345678910", "111111", "000000", "abc123", "abcd1234", "iloveyou", "letmein",
  "letmein123", "welcome", "welcome1", "welcome123", "monkey", "dragon", "football", "baseball", "sunshine", "princess", "admin", "admin123",
  "administrator", "changeme", "trustno1", "superman", "michael", "liverpool", "chelsea", "arsenal", "manchester", "london123",
  "trademan", "trademanconnect", "tradesman", "tradesman1", "builder123", "plumber123",
]);

/** Returns an error message, or null when the password is acceptable. */
export function passwordProblem(password: string, context: { email?: string; name?: string } = {}) {
  if (password.length < PASSWORD_MIN) return `Use at least ${PASSWORD_MIN} characters for your password`;
  if (password.length > PASSWORD_MAX) return `Passwords can be at most ${PASSWORD_MAX} characters`;
  const lower = password.toLowerCase();
  if (COMMON.has(lower) || COMMON.has(lower.replace(/[^a-z0-9]/g, ""))) return "That password is too common. Try a short phrase of three or four random words";
  if (/^(.)\1+$/.test(password)) return "Don't use one repeated character";
  const local = context.email?.split("@")[0]?.toLowerCase();
  if (local && local.length >= 4 && lower.includes(local)) return "Don't include your email address in your password";
  return null;
}

// ---------- input limits (OWASP Input Validation: bound every field) ----------
export const LIMITS = {
  name: 80, email: 254, businessName: 100, title: 120, description: 5000, bio: 2000, message: 4000, quoteMessage: 3000,
  reviewComment: 2000, reviewReply: 1000, reason: 1000, note: 1000, label: 120, reference: 80, postcode: 10, phone: 20,
  price: 1_000_000, durationDays: 730, dayRate: 10_000, years: 80,
} as const;

/** Removes control characters (except newlines and tabs) that can break layouts, logs and CSV exports. */
export const clean = (v: string) => v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f‪-‮⁦-⁩]/g, "").trim();
