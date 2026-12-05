import "server-only";

/**
 * Outgoing email. Sends through Postmark when POSTMARK_SERVER_TOKEN is set (EMAIL_FROM must be a verified sender).
 * Without it, in development (or with EMAIL_DEV_LOG=true) the message is printed to the server log instead, so
 * sign-up links can be followed locally. In production with neither, sending fails and is logged as an error.
 *
 * A failed send never throws: the account action still succeeds and the person can ask for the email again.
 */
export type Email = { to: string; subject: string; text: string };

const DEV_LOG = process.env.NODE_ENV !== "production" || process.env.EMAIL_DEV_LOG === "true";

/** Absolute links in emails always use the configured site address, never the request's Host header
 *  (a forged Host would otherwise put an attacker's domain, and the token, into the link). */
export function siteUrl() {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/+$/, "");
  if (configured) return configured;
  if (process.env.NODE_ENV === "production") throw new Error("NEXT_PUBLIC_SITE_URL must be set to send email links");
  return "http://localhost:3000";
}

export async function sendEmail(msg: Email): Promise<boolean> {
  const token = process.env.POSTMARK_SERVER_TOKEN;
  if (token) {
    try {
      const res = await fetch("https://api.postmarkapp.com/email", {
        method: "POST",
        headers: { Accept: "application/json", "Content-Type": "application/json", "X-Postmark-Server-Token": token },
        body: JSON.stringify({ From: process.env.EMAIL_FROM ?? "TrademanConnect <no-reply@trademanconnect.com>", To: msg.to, Subject: msg.subject, TextBody: msg.text, MessageStream: "outbound" }),
        signal: AbortSignal.timeout(10_000),
      });
      if (res.ok) return true;
      // Postmark's own reason (e.g. 412: account pending approval; 400: sender not confirmed). Addresses are masked.
      const why = await res.json().then((b: { ErrorCode?: number; Message?: string }) => `code ${b.ErrorCode}: ${(b.Message ?? "").replace(/[^\s@'"<>]+@[^\s@'"<>]+/g, "[address]")}`).catch(() => "no details");
      console.error(`[mail] Postmark refused "${msg.subject}" (HTTP ${res.status}, ${why})`);
    } catch (e) {
      console.error(`[mail] Could not reach Postmark for "${msg.subject}": ${(e as Error).message}`);
    }
    return false;
  }
  if (DEV_LOG) {
    if (process.env.EMAIL_SILENT === "1") { // test runs: keep the message where tests can read it
      ((globalThis as { __testOutbox?: Email[] }).__testOutbox ??= []).push(msg);
      return true;
    }
    console.log(`\n[mail] (not sent: development log)\nTo: ${msg.to}\nSubject: ${msg.subject}\n\n${msg.text}\n[/mail]\n`);
    return true;
  }
  console.error(`[mail] Email is not configured (set POSTMARK_SERVER_TOKEN): "${msg.subject}" was not sent`);
  return false;
}

/** "sarah@example.com" → "s****@example.com", for notices sent to the old address. */
export const maskEmail = (e: string) => e.replace(/^(.)[^@]*(@.*)$/, (_, a, b) => `${a}****${b}`);
