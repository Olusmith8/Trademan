import "server-only";
import { prisma, inTx } from "./prisma";
import { sha256 } from "./auth-crypto";
import { DomainError, audit } from "./domain";
import {
  decryptSecret, encryptSecret, generateRecoveryCodes, generateSecret, looksLikeRecoveryCode, normaliseRecoveryCode, otpauthUri, verifyCode,
} from "./totp";
import type { Role } from "./types";

/**
 * Two-factor authentication rules. Admin accounts can see everyone's personal data, so they must use it:
 * an admin can't finish signing in until they have enrolled, and can't turn it off (only reset it, see scripts/mfa-reset.ts).
 */
export const mfaRequiredFor = (u: { role: Role; totpEnabledAt: Date | null }) => u.role === "admin" || u.totpEnabledAt !== null;

const hashCode = (c: string) => sha256(`recovery:${normaliseRecoveryCode(c)}`);

async function secretFor(userId: string) {
  const u = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { totpSecret: true, totpEnabledAt: true, totpLastStep: true } });
  return { ...u, secret: u.totpSecret ? decryptSecret(u.totpSecret) : null };
}

export async function mfaStatus(userId: string) {
  const [u, left] = await Promise.all([
    prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { totpEnabledAt: true } }),
    prisma.recoveryCode.count({ where: { userId, usedAt: null } }),
  ]);
  return { enabledAt: u.totpEnabledAt, recoveryCodesLeft: left };
}

/** Start (or resume) enrolment: returns the secret and the otpauth link for the QR code. */
export async function beginEnrolment(userId: string, account: string) {
  const u = await secretFor(userId);
  if (u.totpEnabledAt) throw new DomainError("Two-factor authentication is already set up");
  let secret = u.secret;
  if (!secret) {
    secret = generateSecret();
    await prisma.user.update({ where: { id: userId }, data: { totpSecret: encryptSecret(secret) } });
  }
  return { secret, uri: otpauthUri(account, secret) };
}

/** Finish enrolment with a code from the app. Returns the recovery codes, which are shown once and stored hashed. */
export async function confirmEnrolment(userId: string, code: string) {
  const u = await secretFor(userId);
  if (u.totpEnabledAt) throw new DomainError("Two-factor authentication is already set up");
  if (!u.secret) throw new DomainError("Start again: the setup has expired");
  const step = verifyCode(u.secret, code, null);
  if (step === null) throw new DomainError("That code didn't match. Check the time on your phone is set automatically, and enter the newest code");
  const codes = generateRecoveryCodes();
  await inTx(async (tx) => {
    await tx.user.update({ where: { id: userId }, data: { totpEnabledAt: new Date(), totpLastStep: step } });
    await tx.recoveryCode.deleteMany({ where: { userId } });
    await tx.recoveryCode.createMany({ data: codes.map((c) => ({ userId, codeHash: hashCode(c) })) });
    await audit(tx, userId, "auth.2fa_enabled", userId);
  });
  return codes;
}

/**
 * Check the second factor at sign-in: a 6-digit app code, or a single-use recovery code.
 * Both are consumed atomically (conditional update), so two requests racing with the same code can't both pass.
 */
export async function verifySecondFactor(userId: string, input: string, { allowRecovery = true } = {}) {
  const u = await secretFor(userId);
  if (!u.totpEnabledAt || !u.secret) throw new DomainError("Two-factor authentication isn't set up for this account");
  const raw = input.trim().slice(0, 40);

  if (allowRecovery && !/^\d[\d\s]*$/.test(raw) && looksLikeRecoveryCode(raw)) {
    const rc = await prisma.recoveryCode.findFirst({ where: { userId, codeHash: hashCode(raw), usedAt: null } });
    const used = rc ? await prisma.recoveryCode.updateMany({ where: { id: rc.id, usedAt: null }, data: { usedAt: new Date() } }) : { count: 0 };
    if (used.count === 1) {
      const remaining = await prisma.recoveryCode.count({ where: { userId, usedAt: null } });
      await audit(prisma, userId, "auth.2fa_recovery_used", userId, `${remaining} left`);
      return { method: "recovery" as const, remaining };
    }
  } else {
    const step = verifyCode(u.secret, raw, u.totpLastStep);
    if (step !== null) {
      const won = await prisma.user.updateMany({ where: { id: userId, OR: [{ totpLastStep: null }, { totpLastStep: { lt: step } }] }, data: { totpLastStep: step } });
      if (won.count === 1) return { method: "totp" as const, remaining: null };
    }
  }
  await audit(prisma, userId, "auth.2fa_failed", userId);
  throw new DomainError("That code isn't right. Enter the newest 6-digit code from your app, or one of your recovery codes");
}

/** New recovery codes (the old ones stop working). Needs a current app code, so a hijacked session alone can't do it. */
export async function regenerateRecoveryCodes(userId: string, code: string) {
  await verifySecondFactor(userId, code, { allowRecovery: false });
  const codes = generateRecoveryCodes();
  await inTx(async (tx) => {
    await tx.recoveryCode.deleteMany({ where: { userId } });
    await tx.recoveryCode.createMany({ data: codes.map((c) => ({ userId, codeHash: hashCode(c) })) });
    await audit(tx, userId, "auth.2fa_recovery_regenerated", userId);
  });
  return codes;
}

/** For a lost phone and no recovery codes: removes two-factor and signs the account out everywhere.
 *  The person must enrol again at their next sign-in (admins can't skip it). Run from scripts/mfa-reset.ts. */
export async function resetTwoFactor(userId: string, actorId: string, reason: string) {
  await inTx(async (tx) => {
    await tx.user.update({ where: { id: userId }, data: { totpSecret: null, totpEnabledAt: null, totpLastStep: null } });
    await tx.recoveryCode.deleteMany({ where: { userId } });
    await tx.session.deleteMany({ where: { userId } });
    await audit(tx, actorId, "auth.2fa_reset", userId, reason.slice(0, 200));
  });
}

