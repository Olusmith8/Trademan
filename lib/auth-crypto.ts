import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual, type ScryptOptions } from "node:crypto";

/**
 * Password hashing with scrypt at the OWASP Password Storage Cheat Sheet's recommended cost
 * (N=2^17, r=8, p=1). Runs asynchronously so a login never blocks the server for other users.
 *
 * Stored format: scrypt$<N>$<r>$<p>$<salt hex>$<hash hex>. The older "salt:hash" format (N=2^14) still verifies and
 * is upgraded transparently on the next successful login (see needsRehash).
 */
const PARAMS = { N: 2 ** 17, r: 8, p: 1 };
const KEYLEN = 32;
const LEGACY = { N: 2 ** 14, r: 8, p: 1 };

function scrypt(password: string, salt: string, p: { N: number; r: number; p: number }): Promise<Buffer> {
  const opts: ScryptOptions = { N: p.N, r: p.r, p: p.p, maxmem: 256 * p.N * p.r + 1024 * 1024 };
  return new Promise((resolve, reject) => scryptCb(password.normalize("NFKC"), salt, KEYLEN, opts, (e, key) => (e ? reject(e) : resolve(key))));
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  const hash = await scrypt(password, salt, PARAMS);
  return `scrypt$${PARAMS.N}$${PARAMS.r}$${PARAMS.p}$${salt}$${hash.toString("hex")}`;
}

function parse(stored: string) {
  if (stored.startsWith("scrypt$")) {
    const [, N, r, p, salt, hash] = stored.split("$");
    const params = { N: Number(N), r: Number(r), p: Number(p) };
    // Refuse parameters that could be abused to exhaust memory if a hash were ever tampered with.
    if (!salt || !hash || !(params.N >= 2 ** 14 && params.N <= 2 ** 20) || params.r !== 8 || params.p < 1 || params.p > 4) return null;
    return { params, salt, hash };
  }
  const [salt, hash] = stored.split(":");
  return salt && hash ? { params: LEGACY, salt, hash } : null;
}

export async function verifyPassword(password: string, stored: string) {
  const parsed = parse(stored);
  if (!parsed) return false;
  const known = Buffer.from(parsed.hash, "hex");
  const test = await scrypt(password, parsed.salt, parsed.params);
  return known.length === test.length && timingSafeEqual(known, test);
}

/** True when a stored hash uses weaker parameters than today's, so it should be replaced after a successful login. */
export function needsRehash(stored: string) {
  const parsed = parse(stored);
  return !parsed || parsed.params.N < PARAMS.N || parsed.params.r !== PARAMS.r || parsed.params.p !== PARAMS.p;
}

/** A pre-computed hash of a random password, verified against when an email isn't registered so that a login
 *  for an unknown account takes as long as one for a real account (no user enumeration by timing). */
let dummy: Promise<string> | null = null;
export const dummyHash = () => (dummy ??= hashPassword(randomBytes(16).toString("hex")));

/** 256-bit random token for session cookies. */
export const randomToken = () => randomBytes(32).toString("base64url");

/** SHA-256, used to store session tokens and rate-limit keys without keeping the raw value. */
export const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
