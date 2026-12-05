import "server-only";
import { prisma, inTx, type Tx } from "./prisma";
import { randomToken, sha256 } from "./auth-crypto";
import { DomainError, audit, notifyMatchingTrades, notify } from "./domain";
import { maskEmail, sendEmail, siteUrl } from "./mail";

/**
 * Email confirmation (OWASP ASVS 2.5 / Forgot Password & Authentication cheat sheets):
 * - 256-bit random token per link; only its SHA-256 is stored, so a database leak can't be turned into links;
 * - single use (consumed with a conditional update, so two clicks racing can't both pass), expires after 24 hours;
 * - a newer link replaces older ones for the same purpose;
 * - a changed address only replaces the old one once the new one is confirmed, and the old address is told.
 * The link opens a page with a Confirm button (a POST), so mail scanners that pre-fetch links don't use it up.
 */
export const LINK_TTL_HOURS = 24;

async function issue(db: Tx, userId: string, purpose: "verify" | "change", email: string) {
  await db.emailToken.deleteMany({ where: { userId, purpose, usedAt: null } });
  const token = randomToken();
  await db.emailToken.create({ data: { tokenHash: sha256(token), userId, purpose, email, expiresAt: new Date(Date.now() + LINK_TTL_HOURS * 3600_000) } });
  return token;
}

const link = (token: string) => `${siteUrl()}/verify-email?token=${encodeURIComponent(token)}`;

/** Build and send; a misconfiguration (no site URL, mail provider down) is logged, never thrown, so it can't break
 *  sign-up or a profile save after they've succeeded. The person can use "Resend email". */
async function deliver(to: string, subject: string, body: (url: string) => string, token: string) {
  try {
    return await sendEmail({ to, subject, text: body(link(token)) });
  } catch (e) {
    console.error(`[mail] "${subject}" not sent: ${(e as Error).message}`);
    return false;
  }
}

/** Sign-up (and "resend"): email a confirmation link. Returns the token (used by tests) and whether it was sent. */
export async function sendVerificationEmail(userId: string) {
  const u = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { name: true, email: true, emailVerifiedAt: true, status: true } });
  if (u.emailVerifiedAt) throw new DomainError("Your email address is already confirmed");
  if (u.status !== "active") throw new DomainError("This account can't be confirmed");
  const token = await issue(prisma, userId, "verify", u.email);
  const sent = await deliver(u.email, "Confirm your email address", (url) =>
    `Hi ${u.name},\n\nPlease confirm your email address for TrademanConnect:\n\n${url}\n\nThe link works once and expires in ${LINK_TTL_HOURS} hours. If you didn't create an account, ignore this email.\n\nTrademanConnect`, token);
  return { token, sent };
}

/** Email change: send a link to the new address. The account keeps the old address until it's clicked. */
export async function requestEmailChange(userId: string, newEmail: string) {
  const u = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { name: true } });
  const token = await issue(prisma, userId, "change", newEmail);
  await audit(prisma, userId, "account.email_change_requested", userId, maskEmail(newEmail));
  const sent = await deliver(newEmail, "Confirm your new email address", (url) =>
    `Hi ${u.name},\n\nConfirm this as your new TrademanConnect email address:\n\n${url}\n\nYour email changes only when you click the link. It works once and expires in ${LINK_TTL_HOURS} hours. If you didn't ask for this, ignore this email.\n\nTrademanConnect`, token);
  return { token, sent };
}

/** The pending email change, if there is one, for the profile page. */
export async function pendingEmailChange(userId: string) {
  const t = await prisma.emailToken.findFirst({ where: { userId, purpose: "change", usedAt: null, expiresAt: { gt: new Date() } }, orderBy: { createdAt: "desc" }, select: { email: true } });
  return t?.email ?? null;
}

export type TokenState = { status: "valid" | "used" | "expired" | "invalid"; purpose?: "verify" | "change" | "reset"; email?: string };

/** Look at a link without using it (for the confirm page). */
export async function inspectEmailToken(raw: string): Promise<TokenState> {
  if (!raw || raw.length > 100) return { status: "invalid" };
  const t = await prisma.emailToken.findUnique({ where: { tokenHash: sha256(raw) } });
  if (!t || t.purpose === "reset") return { status: "invalid" }; // password reset links only work on /reset-password
  if (t.usedAt) return { status: "used", purpose: t.purpose };
  if (t.expiresAt.getTime() <= Date.now()) return { status: "expired", purpose: t.purpose };
  return { status: "valid", purpose: t.purpose, email: t.email };
}

/** Use a link. Returns what was confirmed; throws DomainError if the link can't be used. */
export async function confirmEmailToken(raw: string) {
  if (!raw || raw.length > 100) throw new DomainError("This link isn't valid");
  const result = await inTx(async (tx) => {
    const t = await tx.emailToken.findUnique({ where: { tokenHash: sha256(raw) }, include: { user: { select: { email: true, status: true, role: true } } } });
    if (!t || t.purpose === "reset") throw new DomainError("This link isn't valid. Ask for a new one from your account");
    if (t.usedAt) throw new DomainError("This link has already been used");
    if (t.expiresAt.getTime() <= Date.now()) throw new DomainError("This link has expired. Ask for a new one from your account");
    if (t.user.status !== "active") throw new DomainError("This account can't be confirmed");
    const claimed = await tx.emailToken.updateMany({ where: { id: t.id, usedAt: null }, data: { usedAt: new Date() } });
    if (claimed.count !== 1) throw new DomainError("This link has already been used");

    if (t.purpose === "verify") {
      // The address may have changed since the link was sent; a link only confirms the address it went to.
      if (t.email !== t.user.email) throw new DomainError("This link is for an old email address. Ask for a new one from your account");
      await tx.user.update({ where: { id: t.userId }, data: { emailVerifiedAt: new Date() } });
      // Jobs posted before confirming were kept from trades: send them out now.
      const jobs = await tx.job.findMany({ where: { homeownerId: t.userId, status: { in: ["open", "shortlisting"] } }, select: { id: true, category: true, postcode: true, title: true, skill: true } });
      for (const j of jobs) await notifyMatchingTrades(tx, j);
      await audit(tx, t.userId, "auth.email_verified", t.userId);
      return { userId: t.userId, purpose: "verify" as const, jobsReleased: jobs.length };
    }

    if (await tx.user.count({ where: { email: t.email, id: { not: t.userId } } })) throw new DomainError("That email is now used by another account");
    await tx.user.update({ where: { id: t.userId }, data: { email: t.email, emailVerifiedAt: new Date() } });
    await tx.emailToken.deleteMany({ where: { userId: t.userId, usedAt: null } }); // links to the old address stop working
    await audit(tx, t.userId, "account.email_changed", t.userId, `${maskEmail(t.user.email)} → ${maskEmail(t.email)}`);
    await notify(tx, t.userId, `Your email address was changed to ${t.email}.`, t.user.role === "trade" ? "/pro/profile" : t.user.role === "admin" ? "/admin/security" : "/account/profile");
    return { userId: t.userId, purpose: "change" as const, oldEmail: t.user.email, newEmail: t.email, jobsReleased: 0 };
  });

  if (result.purpose === "change") {
    await sendEmail({
      to: result.oldEmail,
      subject: "Your email address was changed",
      text: `Your TrademanConnect sign-in email was changed to ${maskEmail(result.newEmail)}.\n\nIf this wasn't you, contact support@trademanconnect.com straight away so we can secure your account.\n\nTrademanConnect`,
    });
  }
  return result;
}
