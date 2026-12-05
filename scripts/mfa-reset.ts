/**
 * Reset someone's two-factor authentication when they have lost both their phone and their recovery codes.
 * Needs server (database) access, so it can't be triggered from the website. Check the person's identity first.
 *
 *   npm run mfa:reset -- someone@example.com "Lost phone, identity confirmed by video call"
 *
 * Their sessions end and they're emailed; at their next sign-in they set up two-factor again (admins can't skip it).
 */
import { prisma } from "../lib/prisma";
import { resetTwoFactor } from "../lib/mfa";
import { sendTwoFactorAlert } from "../lib/security-alerts";

async function main() {
  const [email, ...reasonParts] = process.argv.slice(2);
  const reason = reasonParts.join(" ").trim();
  if (!email || !reason) {
    console.error('Usage: npm run mfa:reset -- <email> "<reason>"');
    process.exit(2);
  }
  const user = await prisma.user.findUnique({ where: { email: email.toLowerCase() } });
  if (!user) { console.error(`No account with email ${email}`); process.exit(1); }
  if (!user.totpEnabledAt) console.log("Note: two-factor wasn't fully set up; clearing any half-finished setup.");
  await resetTwoFactor(user.id, user.id, `Reset from the command line: ${reason}`);
  const told = await sendTwoFactorAlert(user, { kind: "reset" });
  console.log(`Two-factor reset for ${user.email} (${user.role}). All their sessions were ended.${told ? " They've been emailed." : " The email to them could NOT be sent: tell them another way."}`);
  await prisma.$disconnect();
}
main().catch((e) => { console.error(e); process.exit(1); });
