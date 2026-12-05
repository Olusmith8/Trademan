import { envKey } from "./encryption";
import { createCipheriv, createDecipheriv, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";

/**
 * Time-based one-time passwords (RFC 6238 / RFC 4226): HMAC-SHA1, 6 digits, 30-second steps. These are the defaults
 * every authenticator app supports (Google Authenticator, Microsoft Authenticator, 1Password, Authy, Bitwarden).
 * OWASP Multifactor Authentication Cheat Sheet: secrets encrypted at rest, codes single-use, small clock-drift window.
 */
export const ISSUER = "TrademanConnect";
const STEP_SEC = 30;
const DIGITS = 6;
const DRIFT_STEPS = 1; // accept the previous and next code too (±30 s of clock drift)

// ---------- base32 (RFC 4648), the encoding authenticator apps use for secrets ----------
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export function base32Encode(buf: Buffer) {
  let bits = 0, value = 0, out = "";
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}
export function base32Decode(s: string) {
  const clean = s.toUpperCase().replace(/[\s=-]/g, "");
  let bits = 0, value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const i = B32.indexOf(ch);
    if (i < 0) throw new Error("Invalid base32");
    value = (value << 5) | i;
    bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}

/** A new 160-bit secret (RFC 4226's recommended length), base32-encoded. */
export const generateSecret = () => base32Encode(randomBytes(20));

export const currentStep = (now = Date.now()) => Math.floor(now / 1000 / STEP_SEC);

/** The code for one time step (HOTP with the step as the counter). */
export function codeAt(secret: string, step: number) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac("sha1", base32Decode(secret)).update(counter).digest();
  const offset = mac[mac.length - 1] & 0x0f;
  const bin = (mac.readUInt32BE(offset) & 0x7fffffff) % 10 ** DIGITS;
  return String(bin).padStart(DIGITS, "0");
}

/**
 * Check a code. Returns the matching time step, or null. A step at or before lastStep is refused, so a code that
 * was already used (or an older one) can't be replayed, even within its 30-second window.
 */
export function verifyCode(secret: string, input: string, lastStep: number | null, now = Date.now()) {
  const code = input.replace(/\s/g, "");
  if (!/^\d{6}$/.test(code)) return null;
  const step = currentStep(now);
  for (let s = step - DRIFT_STEPS; s <= step + DRIFT_STEPS; s++) {
    if (lastStep !== null && s <= lastStep) continue;
    if (timingSafeEqual(Buffer.from(codeAt(secret, s)), Buffer.from(code))) return s;
  }
  return null;
}

/** otpauth:// link encoded in the QR code an authenticator app scans. */
export function otpauthUri(account: string, secret: string) {
  const label = encodeURIComponent(`${ISSUER}:${account}`);
  return `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(ISSUER)}&algorithm=SHA1&digits=${DIGITS}&period=${STEP_SEC}`;
}

// ---------- recovery codes ----------
const RC_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"; // no 0/o, 1/l/i, so codes are easy to read and type
export const RECOVERY_CODE_COUNT = 10;
/** e.g. "k7m3q-x9tz2": 10 characters from 31, about 50 bits each. */
export function generateRecoveryCodes(n = RECOVERY_CODE_COUNT) {
  return Array.from({ length: n }, () => {
    const c = Array.from({ length: 10 }, () => RC_ALPHABET[randomInt(RC_ALPHABET.length)]).join("");
    return `${c.slice(0, 5)}-${c.slice(5)}`;
  });
}
export const normaliseRecoveryCode = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
export const looksLikeRecoveryCode = (s: string) => normaliseRecoveryCode(s).length === 10;

// ---------- secret encryption at rest (AES-256-GCM) ----------
/**
 * Key from MFA_ENCRYPTION_KEY: 32 bytes as 64 hex characters or base64 (generate with `openssl rand -hex 32`).
 * Production refuses to run two-factor without it; development falls back to a fixed key so the demo works.
 */
const key = () => envKey("MFA_ENCRYPTION_KEY", "mfa", "ALLOW_DEV_MFA_KEY");

/** Stored format: v1.<iv>.<auth tag>.<ciphertext>, each base64url. */
export function encryptSecret(secret: string) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const ct = Buffer.concat([c.update(secret, "utf8"), c.final()]);
  return ["v1", iv.toString("base64url"), c.getAuthTag().toString("base64url"), ct.toString("base64url")].join(".");
}
export function decryptSecret(stored: string) {
  const [v, iv, tag, ct] = stored.split(".");
  if (v !== "v1" || !iv || !tag || !ct) throw new Error("Unrecognised two-factor secret format");
  const d = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"));
  d.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([d.update(Buffer.from(ct, "base64url")), d.final()]).toString("utf8");
}
