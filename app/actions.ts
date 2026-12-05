"use server";
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { endSession, homeFor, requireUser, revokeSessions, startSession, currentUser, pendingSession } from "@/lib/session";
import * as MFA from "@/lib/mfa";
import * as EV from "@/lib/email-verification";
import * as PR from "@/lib/password-reset";
import { sendAccountStatusNotice, sendPasswordChangedAlert, sendTwoFactorAlert } from "@/lib/security-alerts";
import { RateLimitError, hit, reset } from "@/lib/rate-limit";
import { clientIp, deviceLabel, safeRedirectPath } from "@/lib/security";
import * as D from "@/lib/domain";
import { processUploads } from "@/lib/job-photos";
import { processDocuments } from "@/lib/verification-docs";
import type { Role, User } from "@/lib/types";

const s = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const n = (f: FormData, k: string) => Number(f.get(k));

const ip = async () => clientIp(await headers());

function withParams(path: string, params: Record<string, string | undefined>) {
  const url = new URL(safeRedirectPath(path), "http://x");
  url.searchParams.delete("error");
  url.searchParams.delete("ok");
  for (const [k, v] of Object.entries(params)) if (v) url.searchParams.set(k, v);
  return url.pathname + url.search + url.hash;
}

type Outcome = void | string | { to?: string; ok?: string };

/** Run a domain mutation for the signed-in user, then redirect back with a flash message. */
async function act(form: FormData, roles: Role | Role[] | undefined, fn: (user: User) => Promise<Outcome>) {
  const back = safeRedirectPath(s(form, "back"));
  const user = await requireUser(roles, back);
  let out: Outcome;
  try {
    out = await fn(user);
  } catch (e) {
    if (e instanceof D.DomainError || e instanceof RateLimitError) redirect(withParams(back, { error: e.message }));
    throw e;
  }
  revalidatePath("/", "layout");
  const o = typeof out === "string" ? { ok: out } : out ?? {};
  redirect(withParams(safeRedirectPath(o.to || s(form, "next") || back), { ok: o.ok }));
}

// ---------- auth ----------
export async function login(form: FormData) {
  const email = s(form, "email").toLowerCase();
  const next = safeRedirectPath(s(form, "next"), "");
  const again = (error: string) => redirect(withParams(`/login${next ? `?next=${encodeURIComponent(next)}` : ""}`, { error }));
  try {
    await hit("loginIp", await ip());
    if (email) await hit("loginAccount", email);
  } catch (e) {
    if (e instanceof RateLimitError) again(e.message);
    throw e;
  }
  const r = await D.authenticate(email, String(form.get("password") ?? ""));
  if ("error" in r) {
    if (r.userId) await D.audit(prisma, r.userId, r.error === "invalid" ? "auth.login_failed" : "auth.login_blocked", r.userId);
    again(r.error === "invalid" ? "Incorrect email or password" : "This account is suspended. Contact support@trademanconnect.com");
    return;
  }
  await reset("loginAccount", email);
  if (MFA.mfaRequiredFor(r.user)) {
    // Password is right, but the account needs a second factor (or, for an admin who hasn't one yet, to set it up).
    await startSession(r.user.id, { mfaPending: true });
    redirect(`/login/2fa${next ? `?next=${encodeURIComponent(next)}` : ""}`);
  }
  await startSession(r.user.id);
  await D.audit(prisma, r.user.id, "auth.login", r.user.id);
  redirect(next || homeFor(r.user.role));
}

// ---------- forgotten password ----------
const RESET_SENT = "If there's an account for that address, we've emailed a link to reset the password. It works for 1 hour. Check your spam folder if it doesn't arrive.";

/** Same response for every address. The email is sent after the response, so timing doesn't reveal accounts either. */
export async function requestPasswordReset(form: FormData) {
  const email = s(form, "email").toLowerCase().slice(0, 254);
  try {
    await hit("resetRequestIp", await ip());
    if (email) await hit("resetRequestEmail", email);
  } catch (e) {
    if (e instanceof RateLimitError) redirect(withParams("/forgot-password", { error: e.message }));
    throw e;
  }
  const r = await PR.createPasswordReset(email);
  if (r) after(() => PR.sendPasswordResetEmail(r));
  redirect(withParams("/forgot-password", { ok: RESET_SENT }));
}

export async function resetPassword(form: FormData) {
  const token = s(form, "token").slice(0, 100);
  const back = `/reset-password?token=${encodeURIComponent(token)}`;
  let email: string, name: string;
  try {
    await hit("resetSubmit", await ip());
    if (String(form.get("password") ?? "") !== String(form.get("confirmPassword") ?? "")) throw new D.DomainError("The passwords don't match");
    ({ email, name } = await PR.resetPassword(token, String(form.get("password") ?? "")));
  } catch (e) {
    if (e instanceof D.DomainError || e instanceof RateLimitError) redirect(withParams(back, { error: e.message }));
    throw e;
  }
  const device = deviceLabel((await headers()).get("user-agent"));
  after(() => sendPasswordChangedAlert({ email, name }, { via: "reset", device }));
  await reset("loginAccount", email); // a locked-out person can sign in straight away with the new password
  await endSession(); // every session was ended; clear this browser's cookie too
  redirect(withParams("/login", { ok: "Your password has been changed and you've been signed out everywhere. Log in with your new password." }));
}

// ---------- two-factor ----------
const device = async () => deviceLabel((await headers()).get("user-agent"));
const twoFactorPage = (next: string) => `/login/2fa${next ? `?next=${encodeURIComponent(next)}` : ""}`;
const TIMED_OUT = "/login?error=Your sign-in timed out. Please log in again";

/** Second step of sign-in: an authenticator code or a recovery code. */
export async function verifyTwoFactor(form: FormData) {
  const next = safeRedirectPath(s(form, "next"), "");
  const p = await pendingSession();
  if (!p || !p.user.totpEnabledAt) redirect(TIMED_OUT);
  let r: Awaited<ReturnType<typeof MFA.verifySecondFactor>>;
  try {
    await hit("mfa", p.userId);
    r = await MFA.verifySecondFactor(p.userId, s(form, "code"));
  } catch (e) {
    if (e instanceof D.DomainError || e instanceof RateLimitError) redirect(withParams(twoFactorPage(next), { error: e.message }));
    throw e;
  }
  await reset("mfa", p.userId);
  await startSession(p.userId);
  await D.audit(prisma, p.userId, "auth.login", p.userId, r.method === "recovery" ? "two-factor: recovery code" : "two-factor: app");
  if (r.method === "recovery") {
    const dev = await device(), remaining = r.remaining;
    after(() => sendTwoFactorAlert(p.user, { kind: "recovery_code_used", remaining }, { device: dev }));
  }
  const warn = r.method === "recovery"
    ? `Signed in with a recovery code. ${r.remaining} left${r.remaining <= 3 ? " — make new ones under Security" : ""}.`
    : undefined;
  redirect(withParams(next || homeFor(p.user.role), { ok: warn }));
}

export type SetupState = { error?: string; codes?: string[] };
/** Confirm two-factor setup with the first code. Returns the recovery codes to show once; the session isn't
 *  upgraded here (so the page isn't re-rendered and the codes stay on screen) but in finishTwoFactorSetup. */
export async function confirmTwoFactorSetup(_prev: SetupState, form: FormData): Promise<SetupState> {
  const p = await pendingSession();
  if (!p) return { error: "Your sign-in timed out. Please log in again." };
  try {
    await hit("mfa", p.userId);
    const codes = await MFA.confirmEnrolment(p.userId, s(form, "code"));
    const dev = await device();
    after(() => sendTwoFactorAlert(p.user, { kind: "enabled" }, { device: dev }));
    return { codes };
  } catch (e) {
    if (e instanceof D.DomainError || e instanceof RateLimitError) return { error: e.message };
    throw e;
  }
}

/** After the recovery codes are saved: swap the pending session for a full one. Only allowed when two-factor was
 *  switched on during this pending session, i.e. by whoever just proved the password and scanned the code. */
export async function finishTwoFactorSetup(form: FormData) {
  const next = safeRedirectPath(s(form, "next"), "");
  const p = await pendingSession();
  if (!p) redirect(TIMED_OUT);
  if (!p.user.totpEnabledAt || p.user.totpEnabledAt < p.createdAt) redirect(twoFactorPage(next));
  await reset("mfa", p.userId);
  await startSession(p.userId);
  await D.audit(prisma, p.userId, "auth.login", p.userId, "two-factor: set up");
  redirect(withParams(next || homeFor(p.user.role), { ok: "Two-factor authentication is on." }));
}

/** New recovery codes from the Security page; needs a current authenticator code. */
export async function regenerateRecoveryCodes(_prev: SetupState, form: FormData): Promise<SetupState> {
  const user = await requireUser(["homeowner", "trade", "admin"], "/admin/security");
  try {
    await hit("mfa", user.id);
    const codes = await MFA.regenerateRecoveryCodes(user.id, s(form, "code"));
    const dev = await device();
    after(() => sendTwoFactorAlert(user, { kind: "codes_regenerated" }, { device: dev }));
    return { codes };
  } catch (e) {
    if (e instanceof D.DomainError || e instanceof RateLimitError) return { error: e.message };
    throw e;
  }
}

export async function register(form: FormData) {
  const role = s(form, "role") === "trade" ? "trade" : "homeowner";
  let user: User;
  try {
    await hit("register", await ip());
    user = await D.registerUser({
      role, name: s(form, "name"), email: s(form, "email"), password: String(form.get("password") ?? ""), postcode: s(form, "postcode"), phone: s(form, "phone") || undefined,
      businessName: s(form, "businessName"), trades: form.getAll("trades").map(String),
    });
  } catch (e) {
    if (e instanceof D.DomainError || e instanceof RateLimitError) redirect(withParams(`/register?as=${role}`, { error: e.message }));
    throw e;
  }
  await startSession(user.id);
  await D.audit(prisma, user.id, "auth.registered", user.id);
  await EV.sendVerificationEmail(user.id);
  const check = `We've emailed a link to ${user.email}. Click it to confirm your address`;
  redirect(withParams(role === "trade" ? "/pro/profile" : "/account", { ok: role === "trade" ? `Welcome! ${check} and start unlocking leads.` : `Welcome! ${check}.` }));
}

export async function logout() {
  const u = (await currentUser()) ?? (await pendingSession())?.user;
  await endSession();
  if (u) await D.audit(prisma, u.id, "auth.logout", u.id);
  redirect("/");
}

// ---------- homeowner ----------
export async function postJob(form: FormData) {
  const fields = {
    title: s(form, "title"), category: s(form, "category"), description: s(form, "description"), postcode: s(form, "postcode"),
    budget: s(form, "budget"), timing: s(form, "timing"), propertyType: s(form, "propertyType"), skill: s(form, "skill") || null,
  };
  let user = await currentUser();
  if (user && user.role !== "homeowner") redirect(withParams("/post-job", { error: "Sign in with a homeowner account to post a job" }));
  // Frictionless: create the homeowner account in the same step if not signed in.
  let jobId: string;
  try {
    // Rate limit first: checking photos is the expensive part.
    if (user) await hit("postJob", user.id);
    else await hit("register", await ip());
    const photos = await processUploads(form.getAll("photos"));
    if (user) {
      jobId = (await D.postJobAs(user.id, { ...fields, photos }, s(form, "phone"), form.get("whatsapp") === "on")).id;
    } else {
      const r = await D.registerAndPostJob({ name: s(form, "name"), email: s(form, "email"), password: String(form.get("password") ?? ""), phone: s(form, "phone"), whatsappOptIn: form.get("whatsapp") === "on" }, { ...fields, photos });
      user = r.user;
      jobId = r.job.id;
      await EV.sendVerificationEmail(user.id);
    }
  } catch (e) {
    if (e instanceof D.DomainError || e instanceof RateLimitError) redirect(withParams("/post-job", { error: e.message }));
    throw e;
  }
  await startSession(user!.id);
  revalidatePath("/", "layout");
  const ok = user!.emailVerifiedAt
    ? "Job posted! Matching tradespeople have been notified."
    : `Job saved. We've emailed a link to ${user!.email}: click it to confirm your address and we'll send your job to matching tradespeople.`;
  redirect(withParams(`/account/jobs/${jobId}`, { ok }));
}

export const decline = async (f: FormData) => act(f, "homeowner", async (u) => { await D.declineQuote(u.id, s(f, "quoteId")); return "Quote declined."; });
export const hire = async (f: FormData) => act(f, "homeowner", async (u) => { await D.hireQuote(u.id, s(f, "quoteId")); return "Hired! Mark the job complete when the work is done."; });
export const completeJob = async (f: FormData) => act(f, "homeowner", async (u) => { await D.completeJob(u.id, s(f, "jobId")); return "Job marked complete. Please leave a review."; });
export const addJobPhotos = async (f: FormData) => act(f, "homeowner", async (u) => {
  await hit("photos", u.id);
  const photos = await processUploads(f.getAll("photos"));
  const added = await D.addJobPhotos(u.id, s(f, "jobId"), photos);
  const blurred = photos.filter((p) => p.redactions.length).length;
  return `${added} photo${added === 1 ? "" : "s"} added.${blurred ? ` We blurred contact details we found in ${blurred} of them for trades who haven't unlocked your job.` : ""}`;
});
export const removeJobPhoto = async (f: FormData) => act(f, "homeowner", async (u) => { await D.removeJobPhoto(u.id, s(f, "photoId")); return "Photo removed."; });
export const cancelJob = async (f: FormData) => act(f, "homeowner", async (u) => { await D.cancelJob(u.id, s(f, "jobId")); return "Job cancelled. Trades who unlocked it have been refunded."; });
export const leaveReview = async (f: FormData) => act(f, "homeowner", async (u) => {
  await D.leaveReview(u.id, s(f, "jobId"), { quality: n(f, "quality"), reliability: n(f, "reliability"), value: n(f, "value"), tidiness: n(f, "tidiness"), comment: s(f, "comment") });
  return "Thanks for your review!";
});
export const disputeCompletion = async (f: FormData) => act(f, "homeowner", async (u) => { await D.disputeCompletion(u.id, s(f, "jobId"), s(f, "reason")); return "Thanks. We've told your tradesperson and our team will help resolve it within 1 working day."; });
export const raiseDispute = async (f: FormData) => act(f, ["homeowner", "trade"], async (u) => { await D.raiseDispute(u.id, s(f, "jobId"), s(f, "reason")); return "Dispute raised. Our team will respond within 1 working day."; });

// ---------- trade ----------
export const submitQuote = async (f: FormData) => act(f, "trade", async (u) => {
  await hit("quote", u.id);
  await D.submitQuote(u.id, s(f, "jobId"), { message: s(f, "message"), priceLow: n(f, "priceLow"), priceHigh: n(f, "priceHigh"), durationDays: n(f, "durationDays"), earliestStart: s(f, "earliestStart") });
  return { to: "/pro/jobs", ok: "Quote sent. The homeowner can accept it or message you." };
});
/** Trade buys a lead for the flat fee. Redirects to Stripe Checkout (or confirms instantly in demo mode). */
export async function unlockLead(f: FormData) {
  const jobId = s(f, "jobId");
  const back = `/pro/leads/${jobId}`;
  const user = await requireUser("trade", back);
  const h = await headers();
  const origin = process.env.NEXT_PUBLIC_SITE_URL && process.env.NODE_ENV === "production" ? process.env.NEXT_PUBLIC_SITE_URL : `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host")}`;
  let dest: string;
  try {
    dest = (await D.startUnlock(user.id, jobId, origin)).redirect;
  } catch (e) {
    if (e instanceof D.DomainError) redirect(withParams(back, { error: e.message }));
    throw e;
  }
  revalidatePath("/", "layout");
  redirect(dest); // our own path, or the Stripe Checkout URL Stripe returned
}
export const tradeCompleteJob = async (f: FormData) => act(f, "trade", async (u) => { await D.tradeCompleteJob(u.id, s(f, "jobId")); return "Marked complete. The homeowner has been asked to confirm."; });
export const withdrawQuote = async (f: FormData) => act(f, "trade", async (u) => { await D.withdrawQuote(u.id, s(f, "quoteId")); return "Quote withdrawn."; });
export const updateAccount = async (f: FormData) => act(f, ["homeowner", "trade", "admin"], async (u) => {
  const currentPassword = String(f.get("currentPassword") ?? "");
  if (currentPassword) await hit("password", u.id);
  const { pendingEmail } = await D.updateAccount(u.id, { name: s(f, "name"), email: s(f, "email"), currentPassword, phone: f.has("phone") ? s(f, "phone") : undefined, whatsappOptIn: f.has("whatsappField") ? f.get("whatsapp") === "on" : undefined, postcode: f.has("postcode") ? s(f, "postcode") : undefined });
  if (pendingEmail) {
    const { sent } = await EV.requestEmailChange(u.id, pendingEmail);
    if (!sent) throw new D.DomainError("Your other details were saved, but we couldn't send the confirmation email for your new address. Please try again in a few minutes");
    return `Saved. We've sent a link to ${pendingEmail}: your email changes when you click it.`;
  }
  return "Your details have been saved.";
});
/** "Resend confirmation email" from the banner. */
export const resendVerification = async (f: FormData) => act(f, ["homeowner", "trade", "admin"], async (u) => {
  await hit("verifyEmail", u.id);
  const { sent } = await EV.sendVerificationEmail(u.id);
  if (!sent) throw new D.DomainError("We couldn't send the email just now. Please try again in a few minutes");
  return `We've sent a new link to ${u.email}.`;
});

/** The Confirm button on /verify-email. The link alone proves the mailbox, so signing in isn't required. */
export async function confirmEmail(form: FormData) {
  const token = s(form, "token");
  let r: Awaited<ReturnType<typeof EV.confirmEmailToken>>;
  try {
    r = await EV.confirmEmailToken(token);
  } catch (e) {
    if (e instanceof D.DomainError) redirect(withParams(`/verify-email?token=${encodeURIComponent(token.slice(0, 100))}`, { error: e.message }));
    throw e;
  }
  revalidatePath("/", "layout");
  const ok = r.purpose === "change"
    ? `Your email address is now ${r.newEmail}.`
    : r.jobsReleased ? `Email confirmed. Your job${r.jobsReleased === 1 ? " has" : "s have"} been sent to matching tradespeople.` : "Email confirmed. Thank you!";
  const me = await currentUser();
  redirect(withParams(me?.id === r.userId ? homeFor(me.role) : "/login", { ok: me?.id === r.userId ? ok : `${ok} Please log in.` }));
}

export const changePassword = async (f: FormData) => act(f, ["homeowner", "trade", "admin"], async (u) => {
  if (String(f.get("newPassword") ?? "") !== String(f.get("confirmPassword") ?? "")) throw new D.DomainError("The new passwords don't match");
  await hit("password", u.id);
  await D.changePassword(u.id, String(f.get("currentPassword") ?? ""), String(f.get("newPassword") ?? ""));
  const others = await revokeSessions(u.id, true); // a changed password must lock out anyone else using the account
  const device = deviceLabel((await headers()).get("user-agent"));
  after(() => sendPasswordChangedAlert(u, { via: "profile", device, otherDevicesSignedOut: others }));
  return others ? `Password changed. ${others} other device${others === 1 ? " has" : "s have"} been signed out.` : "Password changed.";
});
export const signOutOtherDevices = async (f: FormData) => act(f, ["homeowner", "trade", "admin"], async (u) => {
  const n = await revokeSessions(u.id, true);
  await D.audit(prisma, u.id, "auth.sessions_revoked", u.id, `${n} session(s)`);
  return n ? `Signed out of ${n} other device${n === 1 ? "" : "s"}.` : "No other devices were signed in.";
});
/** Right to erasure: needs the password and typing DELETE, then signs the browser out. */
export async function deleteAccount(f: FormData) {
  const back = safeRedirectPath(s(f, "back"), "/account/profile");
  const user = await requireUser(["homeowner", "trade"], back);
  try {
    if (s(f, "confirm").toUpperCase() !== "DELETE") throw new D.DomainError("Type DELETE to confirm");
    await hit("password", user.id);
    await D.deleteAccount(user.id, String(f.get("password") ?? ""));
  } catch (e) {
    if (e instanceof D.DomainError || e instanceof RateLimitError) redirect(withParams(back, { error: e.message }));
    throw e;
  }
  await endSession();
  revalidatePath("/", "layout");
  redirect("/?ok=" + encodeURIComponent("Your account and personal data have been deleted."));
}
export const replyToReview = async (f: FormData) => act(f, "trade", async (u) => { await D.replyToReview(u.id, s(f, "reviewId"), s(f, "reply")); return "Reply published."; });
export const updateProfile = async (f: FormData) => act(f, "trade", async (u) => {
  await D.updateTradeProfile(u.id, { businessName: s(f, "businessName"), bio: s(f, "bio"), trades: f.getAll("trades").map(String), skills: f.getAll("skills").map(String), radiusMiles: n(f, "radiusMiles"), yearsExperience: n(f, "yearsExperience"), dayRate: n(f, "dayRate") || undefined, postcode: s(f, "postcode"), phone: s(f, "phone"), whatsappOptIn: f.get("whatsapp") === "on" });
  return "Profile saved.";
});
export const submitVerification = async (f: FormData) => act(f, "trade", async (u) => {
  await hit("photos", u.id); // each upload is decoded and re-encoded
  const kind = s(f, "kind");
  const { documents, pdfPagesDropped } = await processDocuments(f.getAll("documents"), { allowPdf: kind === "insurance" });
  await D.submitVerification(u.id, { kind: kind as any, label: s(f, "label"), reference: s(f, "reference"), expiresAt: s(f, "expiresAt"), itemId: s(f, "itemId") || undefined, docType: s(f, "docType") || undefined, documents });
  return `Submitted for review — usually within 1 working day.${pdfPagesDropped ? ` We kept the first ${documents.length} pages of your PDF; if your certificate is further in, upload just that page.` : ""}`;
});

// ---------- shared ----------
export const sendMessage = async (f: FormData) => act(f, ["homeowner", "trade"], async (u) => {
  await hit("message", u.id);
  const r = await D.sendMessage(u.id, s(f, "threadId"), s(f, "body"));
  return r.redacted ? "Sent." : undefined;
});

// ---------- admin ----------
export const adminRemoveJob = async (f: FormData) => act(f, "admin", async (u) => { await D.adminRemoveJob(u.id, s(f, "jobId"), s(f, "reason")); return "Job removed and trades' unlock fees refunded."; });
export const adminRestoreJob = async (f: FormData) => act(f, "admin", async (u) => { await D.adminRestoreJob(u.id, s(f, "jobId")); return "Job restored."; });
export const adminSetUserStatus = async (f: FormData) => act(f, "admin", async (u) => {
  const who = await D.adminSetUserStatus(u.id, s(f, "userId"), s(f, "status") as any, s(f, "reason"));
  after(() => sendAccountStatusNotice(who, { status: who.status as "suspended" | "active", role: who.role }));
  return who.status === "suspended" ? "Account suspended, signed out everywhere and emailed." : "Account reinstated and emailed.";
});
export const adminReviewVerification = async (f: FormData) => act(f, "admin", async (u) => { await D.adminReviewVerification(u.id, s(f, "tradeId"), s(f, "itemId"), s(f, "decision") as any, s(f, "note")); return "Verification updated."; });
export const adminReviewMessage = async (f: FormData) => act(f, "admin", async (u) => { await D.adminReviewMessage(u.id, s(f, "messageId"), s(f, "action") as any); return "Message reviewed."; });
export const adminResolveDispute = async (f: FormData) => act(f, "admin", async (u) => { await D.adminResolveDispute(u.id, s(f, "disputeId"), s(f, "resolution"), f.get("refund") === "on"); return "Dispute resolved."; });
export const adminHideReview = async (f: FormData) => act(f, "admin", async (u) => { await D.adminHideReview(u.id, s(f, "reviewId"), s(f, "hidden") === "1"); return "Review updated."; });
export const adminRunRefunds = async (f: FormData) => act(f, "admin", async (u) => { const c = await D.refundStaleUnlocks(); const k = await D.autoConfirmCompletions(); const p = await D.purgeExpiredData(); const r = await D.releaseSkillLeads(); await D.audit(prisma, u.id, "daily_jobs.run", "system", `${c} refunds, ${k} completions confirmed, ${r.jobs} skill-first leads widened, purged ${JSON.stringify(p)}`); return `${c} stale unlock(s) refunded, ${k} completion(s) auto-confirmed, ${r.jobs} skill-first lead(s) opened to the whole trade, ${p.sessions + p.notifications + p.moderationCopies + p.documents} expired record(s) purged.`; });
export const adminRefundUnlock = async (f: FormData) => act(f, "admin", async (u) => { await D.adminRefundUnlock(u.id, s(f, "unlockId"), s(f, "reason")); return "Refund processed."; });
