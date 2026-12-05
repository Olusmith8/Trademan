import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

/**
 * AES-256-GCM keys from the environment: 32 bytes as 64 hex characters or base64 (generate with `openssl rand -hex 32`).
 * Production refuses to run without the key; development falls back to a fixed key so the demo works.
 */
export function envKey(name: string, devLabel: string, allowDevFlag: string) {
  const raw = process.env[name]?.trim();
  if (raw) {
    const k = /^[0-9a-f]{64}$/i.test(raw) ? Buffer.from(raw, "hex") : Buffer.from(raw, "base64");
    if (k.length !== 32) throw new Error(`${name} must be 32 bytes (64 hex characters or base64)`);
    return k;
  }
  if (process.env.NODE_ENV === "production" && process.env[allowDevFlag] !== "true") {
    throw new Error(`${name} is not set. Generate one with: openssl rand -hex 32`);
  }
  return createHash("sha256").update(`trademanconnect-development-only-${devLabel}-key`).digest();
}

/** Encrypt bytes: 1-byte version, 12-byte IV, 16-byte auth tag, then ciphertext. */
export function encryptBytes(plain: Buffer, key: Buffer) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key, iv);
  const ct = Buffer.concat([c.update(plain), c.final()]);
  return Buffer.concat([Buffer.from([1]), iv, c.getAuthTag(), ct]);
}
export function decryptBytes(stored: Buffer, key: Buffer) {
  if (stored[0] !== 1 || stored.length < 29) throw new Error("Unrecognised encrypted format");
  const d = createDecipheriv("aes-256-gcm", key, stored.subarray(1, 13));
  d.setAuthTag(stored.subarray(13, 29));
  return Buffer.concat([d.update(stored.subarray(29)), d.final()]);
}

/** Key for verification document images (DOCUMENT_ENCRYPTION_KEY). Keep it apart from the two-factor key. */
export const documentKey = () => envKey("DOCUMENT_ENCRYPTION_KEY", "documents", "ALLOW_DEV_DOCUMENT_KEY");
