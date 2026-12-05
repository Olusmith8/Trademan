import "server-only";
import { prisma, inTx } from "./prisma";
import { hashPassword, randomToken, sha256 } from "./auth-crypto";
import { DomainError, audit, checkPassword, notifyMatchingTrades } from "./domain";
import { clean, LIMITS } from "./security";
import { sendEmail, siteUrl } from "./mail";

/**
 * Forgotten password (OWASP Forgot Password Cheat Sheet):
 * - the same answer whether or not the address has an account, and the email is sent after the response (see the
 *   action), so neither the message nor the timing reveals who is registered;
 * - 256-bit single-use token, only its SHA-256 stored, valid for 1 hour; a newer request replaces older links;
 * - the link opens a form (no state change on GET), and the token is consumed atomically with the password change;
 * - afterwards every session is ended and the person is told by email. The reset does NOT sign them in, and
 *   two-factor is still asked for at the next sign-in, so a stolen mailbox alone can't get into an admin account.
 */
export const RESET_TTL_MINUTES = 60;

export type ResetEmail = { to: string; name: string; token: string };

/** Create a reset link if the address belongs to an active account. Returns what to email, or null (never an error). */
export async function createPasswordReset(emailRaw: string): Promise<ResetEmail | null> {
  const email = clean(emailRaw).toLowerCase().slice(0, LIMITS.email);
  const u = email ? await prisma.user.findUnique({ where: { email }, select: { id: true, name: true, email: true, status: true } }) : null;
  if (!u || u.status !== "active") return null;
  const token = randomToken();
  await inTx(async (tx) => {
    await tx.emailToken.deleteMany({ where: { userId: u.id, purpose: "reset", usedAt: null } });
    await tx.emailToken.create({ data: { tokenHash: sha256(token), userId: u.id, purpose: "reset", email: u.email, expiresAt: new Date(Date.now() + RESET_TTL_MINUTES * 60_000) } });
    await audit(tx, u.id, "auth.password_reset_requested", u.id);
  });
  return { to: u.email, name: u.name, token };
}

export async function sendPasswordResetEmail(r: ResetEmail) {
  try {
    await sendEmail({
      to: r.to,
      subject: "Reset your password",
      text: `Hi ${r.name},\n\nSomeone (hopefully you) asked to reset your TrademanConnect password. Choose a new one here:\n\n${siteUrl()}/reset-password?token=${encodeURIComponent(r.token)}\n\nThe link works once and expires in ${RESET_TTL_MINUTES} minutes. If you didn't ask for this, ignore this email: your password stays the same.\n\nTrademanConnect`,
    });
  } catch (e) {
    console.error(`[mail] password reset email not sent: ${(e as Error).message}`);
  }
}

export type ResetLinkState = { status: "valid" | "used" | "expired" | "invalid"; email?: string };

/** Look at a reset link without using it (for the form page). */
export async function inspectResetToken(raw: string): Promise<ResetLinkState> {
  if (!raw || raw.length > 100) return { status: "invalid" };
  const t = await prisma.emailToken.findUnique({ where: { tokenHash: sha256(raw) }, include: { user: { select: { status: true, email: true } } } });
  if (!t || t.purpose !== "reset" || t.user.status !== "active" || t.email !== t.user.email) return { status: "invalid" };
  if (t.usedAt) return { status: "used" };
  if (t.expiresAt.getTime() <= Date.now()) return { status: "expired" };
  return { status: "valid", email: t.email };
}

/** Set the new password from a link. Ends every session. Returns who to alert (the caller sends sendPasswordChangedAlert). */
export async function resetPassword(raw: string, password: string) {
  if (!raw || raw.length > 100) throw new DomainError("This link isn't valid. Ask for a new one");
  const t = await prisma.emailToken.findUnique({ where: { tokenHash: sha256(raw) }, include: { user: { select: { id: true, email: true, name: true, status: true } } } });
  if (!t || t.purpose !== "reset" || t.user.status !== "active" || t.email !== t.user.email) throw new DomainError("This link isn't valid. Ask for a new one");
  if (t.usedAt) throw new DomainError("This link has already been used. Ask for a new one if you still need it");
  if (t.expiresAt.getTime() <= Date.now()) throw new DomainError("This link has expired. Ask for a new one");
  checkPassword(password, { email: t.user.email, name: t.user.name });
  const passwordHash = await hashPassword(password); // slow: done before the transaction

  await inTx(async (tx) => {
    const claimed = await tx.emailToken.updateMany({ where: { id: t.id, usedAt: null, expiresAt: { gt: new Date() } }, data: { usedAt: new Date() } });
    if (claimed.count !== 1) throw new DomainError("This link has already been used. Ask for a new one if you still need it");
    await tx.user.update({
      where: { id: t.userId },
      // Following the emailed link proves the person controls the address, so it also counts as confirming it.
      data: { passwordHash },
    });
    const newlyVerified = await tx.user.updateMany({ where: { id: t.userId, emailVerifiedAt: null }, data: { emailVerifiedAt: new Date() } });
    if (newlyVerified.count) {
      const jobs = await tx.job.findMany({ where: { homeownerId: t.userId, status: { in: ["open", "shortlisting"] } }, select: { id: true, category: true, postcode: true, title: true, skill: true } });
      for (const j of jobs) await notifyMatchingTrades(tx, j);
      await audit(tx, t.userId, "auth.email_verified", t.userId, "via password reset");
    }
    await tx.emailToken.deleteMany({ where: { userId: t.userId, purpose: "reset", usedAt: null } });
    await tx.session.deleteMany({ where: { userId: t.userId } });
    await audit(tx, t.userId, "auth.password_reset", t.userId);
  });

  return { email: t.user.email, name: t.user.name };
}
