import "server-only";
import { sendEmail, siteUrl } from "./mail";

/**
 * Security notices sent to the account's email (OWASP ASVS 2.5.5 / 3.7: tell the user about credential changes).
 * They say what happened, when and from what kind of device, and how to lock the account if it wasn't them.
 * They never contain a password, code or a link that changes anything by itself. A failed send is logged, never thrown.
 */
type To = { email: string; name: string };
const when = (d: Date) => d.toLocaleString("en-GB", { timeZone: "Europe/London", dateStyle: "full", timeStyle: "short" });
const forgotUrl = () => { try { return `${siteUrl()}/forgot-password`; } catch { return "/forgot-password"; } };

async function alert(to: To, subject: string, lines: { what: string; device?: string | null; at?: Date; extra?: string[]; ifYou?: string; ifNot?: string; risk: string; steps: string[] }) {
  const text = [
    `Hi ${to.name},`,
    "",
    lines.what,
    "",
    `When: ${when(lines.at ?? new Date())} (UK time)`,
    ...(lines.device !== undefined ? [`Device: ${lines.device || "Unknown device"}`] : []),
    ...(lines.extra?.length ? ["", ...lines.extra] : []),
    "",
    lines.ifYou ?? "If this was you, there's nothing more to do.",
    "",
    `${lines.ifNot ?? "If it wasn't you"}, ${lines.risk} Do this now:`,
    ...lines.steps.map((l, i) => `${i + 1}. ${l}`),
    "",
    "TrademanConnect",
  ].join("\n");
  try {
    return await sendEmail({ to: to.email, subject, text });
  } catch (e) {
    console.error(`[mail] "${subject}" alert not sent: ${(e as Error).message}`);
    return false;
  }
}

const LOCK_ACCOUNT = () => [
  `Set a new password now at ${forgotUrl()} (this signs everyone out).`,
  "Change your email account's password too.",
  "Tell us at support@trademanconnect.com.",
];

export function sendPasswordChangedAlert(to: To, info: { via: "profile" | "reset"; device?: string | null; otherDevicesSignedOut?: number; at?: Date }) {
  const signedOut = info.via === "reset"
    ? "You've been signed out on every device."
    : info.otherDevicesSignedOut ? `${info.otherDevicesSignedOut} other device${info.otherDevicesSignedOut === 1 ? " was" : "s were"} signed out.` : "";
  return alert(to, "Your password was changed", {
    what: `Your TrademanConnect password ${info.via === "reset" ? "was reset using a link sent to this address" : "was changed from your profile"}.`,
    device: info.device ?? null, at: info.at, extra: signedOut ? [signedOut] : [],
    risk: "someone may have access to your account or your email.", steps: LOCK_ACCOUNT(),
  });
}

/** Tells someone their account was suspended or reinstated by our team. The admin's internal reason isn't included. */
export async function sendAccountStatusNotice(to: To, change: { status: "suspended" | "active"; role: string }) {
  const trade = change.role === "trade";
  const text = (change.status === "suspended" ? [
    `Hi ${to.name},`, "",
    "Your TrademanConnect account has been suspended by our team, and you've been signed out.", "",
    trade ? "While it's suspended you can't sign in, your profile doesn't appear in search, and you won't receive new leads." : "While it's suspended you can't sign in, and your jobs aren't shown to tradespeople.", "",
    "If you think this is a mistake, or you'd like to know more, reply to support@trademanconnect.com and we'll look into it.", "",
    "TrademanConnect",
  ] : [
    `Hi ${to.name},`, "",
    "Good news: your TrademanConnect account has been reinstated. You can sign in again as normal.", "",
    trade ? "Your profile is back in search and you'll receive leads again." : "Your open jobs are visible to tradespeople again.", "",
    "TrademanConnect",
  ]).join("\n");
  const subject = change.status === "suspended" ? "Your TrademanConnect account has been suspended" : "Your TrademanConnect account has been reinstated";
  try { return await sendEmail({ to: to.email, subject, text }); }
  catch (e) { console.error(`[mail] "${subject}" not sent: ${(e as Error).message}`); return false; }
}

export type TwoFactorEvent =
  | { kind: "enabled" }
  | { kind: "codes_regenerated" }
  | { kind: "recovery_code_used"; remaining: number }
  | { kind: "reset" };

export function sendTwoFactorAlert(to: To, event: TwoFactorEvent, info: { device?: string | null; at?: Date } = {}) {
  const base = { device: info.device ?? null, at: info.at };
  switch (event.kind) {
    case "enabled":
      return alert(to, "Two-factor authentication is on", {
        ...base,
        what: "Two-factor authentication was turned on for your TrademanConnect account. From now on you'll enter a code from your authenticator app when you sign in.",
        extra: ["Keep your recovery codes somewhere safe: they're the only way in if you lose your phone."],
        risk: "someone knows your password and has linked their own authenticator app.", steps: LOCK_ACCOUNT(),
      });
    case "codes_regenerated":
      return alert(to, "New two-factor recovery codes", {
        ...base,
        what: "New recovery codes were made for your TrademanConnect account. Your old recovery codes no longer work.",
        risk: "someone is signed in to your account and has your authenticator app.", steps: LOCK_ACCOUNT(),
      });
    case "recovery_code_used":
      return alert(to, "A recovery code was used to sign in", {
        ...base,
        what: "Someone signed in to your TrademanConnect account using one of your recovery codes instead of your authenticator app.",
        extra: [`${event.remaining} recovery code${event.remaining === 1 ? "" : "s"} left.${event.remaining <= 3 ? " Make new ones under Your security soon." : ""}`],
        risk: "someone has your password and one of your recovery codes.", steps: LOCK_ACCOUNT(),
      });
    case "reset":
      return alert(to, "Two-factor authentication was reset", {
        at: info.at,
        what: "Two-factor authentication was removed from your TrademanConnect account by our support team, and you've been signed out on every device. You'll set it up again with a new QR code the next time you sign in.",
        ifYou: "If you asked us to reset it, there's nothing more to do.", ifNot: "If you didn't ask us to",
        risk: "someone may have tricked our support team.", steps: ["Contact support@trademanconnect.com straight away.", `Set a new password at ${forgotUrl()}.`],
      });
  }
}
