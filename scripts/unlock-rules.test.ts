import { prisma } from "../lib/prisma";
import * as d from "../lib/domain";
import { leadsForTrade, photoVariantFor, searchTrades } from "../lib/queries";
import { normalisePhone } from "../lib/phone";
import { canWhatsApp, whatsappLink } from "../lib/whatsapp";
import { scanMessage } from "../lib/moderation";
import { scryptSync } from "node:crypto";
import { needsRehash, sha256 } from "../lib/auth-crypto";
import { safeRedirectPath, passwordProblem } from "../lib/security";
import { hit, reset } from "../lib/rate-limit";
import * as mfa from "../lib/mfa";
import * as totp from "../lib/totp";
import * as ev from "../lib/email-verification";
import * as pr from "../lib/password-reset";
import { sendPasswordChangedAlert, sendTwoFactorAlert } from "../lib/security-alerts";
import { distanceMiles, isKnownPostcode, normalisePostcode, outwardCode } from "../lib/postcodes";
import { isSkillOf, skillLabel } from "../lib/catalog";
import sharp from "sharp";
import { processPhoto, processUploads, readText } from "../lib/job-photos";
import { findSensitiveText } from "../lib/photo-redaction";
import { processDocuments, readDocument } from "../lib/verification-docs";
import { decryptBytes, documentKey } from "../lib/encryption";
import { makePdf } from "./fixtures/make-pdf";

const tag = `t${Date.now()}`;
const PW = "violet kettle harbour 42"; // passes the password policy
const erased: string[] = []; // deleted test accounts lose their @test.local email, so track them for cleanup
let pass = 0, failN = 0;
const ok = (c: unknown, m: string) => { c ? pass++ : failN++; console.log(`${c ? "PASS" : "FAIL"} ${m}`); };
const throws = async (p: Promise<unknown>, re: RegExp, m: string) => { try { await p; ok(false, m + " (did not throw)"); } catch (e) { ok(re.test((e as Error).message), `${m} → "${(e as Error).message}"`); } };
const job = { title: "Fix leaking kitchen tap [test]", category: "plumber", description: "Kitchen mixer tap drips constantly and the base is loose. Need replacing.", postcode: "M1 1AA", budget: "under-500", timing: "urgent", propertyType: "flat" };

async function main() {
  process.env.EMAIL_SILENT = "1";
  await cleanup();
  const home = await d.registerUser({ role: "homeowner", name: "Test Home", email: `${tag}-h@test.local`, password: PW, postcode: "M1 1AA" });
  const admin = await prisma.user.findFirstOrThrow({ where: { role: "admin" } });
  const trades = [];
  for (let i = 0; i < 6; i++) trades.push(await d.registerUser({ role: "trade", name: `Trade ${i}`, email: `${tag}-t${i}@test.local`, password: PW, postcode: "M1 1AA", businessName: `${tag} Plumbing ${i}`, trades: ["plumber"] }));
  for (const u of [home, ...trades]) await ev.confirmEmailToken((await ev.sendVerificationEmail(u.id)).token); // confirm through the real link flow

  // 1. cap of 2
  const j1 = await d.createJob(home.id, job);
  ok((await leadsForTrade(trades[0].id)).some((l) => l.job.id === j1.id), "fresh job visible in lead feed");
  await throws(d.submitQuote(trades[0].id, j1.id, { message: "Can do it this week, parts included", priceLow: 80, priceHigh: 120, durationDays: 1, earliestStart: "2026-12-10" }), /unlock/i, "quote without unlock is refused");
  const r = await d.startUnlock(trades[0].id, j1.id, "http://localhost:3000");
  ok(r.redirect.includes("demo"), "demo-mode unlock redirects with ok message");
  await d.startUnlock(trades[1].id, j1.id, "http://localhost:3000");
  const paid = await prisma.unlock.findMany({ where: { jobId: j1.id, status: "paid" } });
  ok(paid.length === 2 && paid.every((u) => u.amountPence === 250), "2 paid unlocks of 250p");
  ok((await prisma.job.findUniqueOrThrow({ where: { id: j1.id } })).status === "shortlisting", "job moves to Trades engaged");
  await throws(d.startUnlock(trades[2].id, j1.id, "x"), /already been unlocked by 2/, "third unlock blocked");
  await throws(d.startUnlock(trades[0].id, j1.id, "x"), /already unlocked/, "double unlock blocked");
  ok(!(await leadsForTrade(trades[2].id)).some((l) => l.job.id === j1.id), "job hidden from third trade's feed");
  ok((await leadsForTrade(trades[0].id)).some((l) => l.job.id === j1.id && l.unlocked), "job still in unlocker's feed");
  await d.submitQuote(trades[0].id, j1.id, { message: "Can do it this week, parts included", priceLow: 80, priceHigh: 120, durationDays: 1, earliestStart: "2026-12-10" });
  ok((await prisma.quote.count({ where: { jobId: j1.id } })) === 1, "quote submitted after unlock");

  // 2. race
  const j2 = await d.createJob(home.id, { ...job, title: "Replace bathroom radiator [test]" });
  const res = await Promise.allSettled(trades.slice(0, 6).map((t) => d.startUnlock(t.id, j2.id, "x")));
  const won = res.filter((x) => x.status === "fulfilled").length;
  ok(won === 2 && (await prisma.unlock.count({ where: { jobId: j2.id, status: "paid" } })) === 2, `6 concurrent unlocks → exactly 2 succeed (got ${won})`);

  // 3. cancel refunds
  await d.cancelJob(home.id, j2.id);
  const after = await prisma.unlock.findMany({ where: { jobId: j2.id, status: { in: ["paid", "refunded"] } } });
  ok(after.length === 2 && after.every((u) => u.status === "refunded" && u.refundedAt && !u.refundError), "cancel refunds both unlocks");

  // 4. admin refund
  const target = paid[1];
  await d.adminRefundUnlock(admin.id, target.id, "test refund");
  ok((await prisma.unlock.findUniqueOrThrow({ where: { id: target.id } })).status === "refunded", "admin refund marks unlock refunded");
  await throws(d.adminRefundUnlock(admin.id, target.id, "again"), /Only paid/, "refunding twice refused");
  await throws(d.startUnlock(target.tradeId, j1.id, "x"), /refunded/, "refunded trade cannot re-buy");

  // 5. trade-marked completion: confirm / dispute / auto-confirm
  const quoteForm = { message: "Can do it this week, parts included", priceLow: 80, priceHigh: 120, durationDays: 1, earliestStart: "2026-12-10" };
  const q1 = await prisma.quote.findFirstOrThrow({ where: { jobId: j1.id, tradeId: trades[0].id } });
  await d.hireQuote(home.id, q1.id);
  await throws(d.tradeCompleteJob(trades[1].id, j1.id), /Only the hired trade/, "non-hired trade can't mark complete");
  await d.tradeCompleteJob(trades[0].id, j1.id);
  let jj = await prisma.job.findUniqueOrThrow({ where: { id: j1.id } });
  ok(jj.status === "hired" && jj.tradeCompletedAt, "trade mark keeps job hired, awaiting confirmation");
  await throws(d.tradeCompleteJob(trades[0].id, j1.id), /already marked/, "trade can't mark twice");
  await throws(d.disputeCompletion(home.id, j1.id, "short"), /20\+/, "dispute needs a reason");
  await d.disputeCompletion(home.id, j1.id, "Two sockets still don't work and the tiles are cracked");
  jj = await prisma.job.findUniqueOrThrow({ where: { id: j1.id } });
  const disp = await prisma.dispute.findFirstOrThrow({ where: { jobId: j1.id, status: "open" } });
  ok(jj.status === "hired" && !jj.tradeCompletedAt && disp.reason.startsWith("Completion disputed"), "homeowner dispute withdraws the claim and opens a dispute");
  await throws(d.tradeCompleteJob(trades[0].id, j1.id), /open dispute/, "can't re-mark while disputed");
  await d.adminResolveDispute(admin.id, disp.id, "Trade agreed to return and fix", false);
  await d.tradeCompleteJob(trades[0].id, j1.id);
  ok((await d.autoConfirmCompletions()) >= 0 && (await prisma.job.findUniqueOrThrow({ where: { id: j1.id } })).status === "hired", "fresh claim is not auto-confirmed");
  await prisma.job.update({ where: { id: j1.id }, data: { tradeCompletedAt: new Date(Date.now() - 8 * 864e5) } });
  await d.autoConfirmCompletions();
  ok((await prisma.job.findUniqueOrThrow({ where: { id: j1.id } })).status === "completed", "claim older than 7 days is auto-confirmed");

  const j3 = await d.createJob(home.id, { ...job, title: "Replace kitchen sink waste [test]" });
  await d.startUnlock(trades[2].id, j3.id, "x");
  await d.submitQuote(trades[2].id, j3.id, quoteForm);
  await d.hireQuote(home.id, (await prisma.quote.findFirstOrThrow({ where: { jobId: j3.id } })).id);
  await d.tradeCompleteJob(trades[2].id, j3.id);
  await d.completeJob(home.id, j3.id);
  ok((await prisma.job.findUniqueOrThrow({ where: { id: j3.id } })).status === "completed", "homeowner confirms trade-marked completion");

  // 6. phone numbers, posting and profile
  ok(normalisePhone("+44 7700-900123") === "07700 900123" && normalisePhone("020 7946 0018") === "020 7946 0018" && normalisePhone("12345") === null, "UK phone numbers normalised / rejected");
  await throws(d.postJobAs(home.id, { ...job, title: "Paint hallway [test]" }, ""), /phone number/, "posting a job requires a phone number");
  await throws(d.postJobAs(home.id, { ...job, title: "Paint hallway [test]" }, "0123"), /valid UK/, "invalid phone rejected");
  await d.postJobAs(home.id, { ...job, title: "Paint hallway [test]" }, "+447700900555");
  ok((await prisma.user.findUniqueOrThrow({ where: { id: home.id } })).phone === "07700 900555", "phone from job posting saved to profile");
  await throws(d.registerAndPostJob({ name: "No Phone", email: `${tag}-np@test.local`, password: PW }, { ...job, title: "Paint hallway [test]" }), /phone number/, "new account posting a job requires a phone number");
  await throws(d.updateAccount(home.id, { name: "Renamed Home", email: `${tag}-h2@test.local` }), /current password/, "changing email needs the current password");
  const change = await d.updateAccount(home.id, { name: "Renamed Home", email: `${tag}-h2@test.local`, phone: "07700 900777", postcode: "M2 3AB", currentPassword: PW });
  ok(change.pendingEmail === `${tag}-h2@test.local` && (await prisma.user.findUniqueOrThrow({ where: { id: home.id } })).email === `${tag}-h@test.local`, "a new email isn't applied until it's confirmed");
  const changeLink = await ev.requestEmailChange(home.id, change.pendingEmail!);
  ok((await ev.pendingEmailChange(home.id)) === `${tag}-h2@test.local`, "the pending change is shown on the profile");
  ok((await ev.confirmEmailToken(changeLink.token)).purpose === "change", "clicking the link changes the email");
  const hu = await prisma.user.findUniqueOrThrow({ where: { id: home.id } });
  ok(hu.name === "Renamed Home" && hu.email === `${tag}-h2@test.local` && hu.phone === "07700 900777" && hu.postcode === "M2 3AB", "homeowner updates their details");
  await throws(d.updateAccount(home.id, { name: "x", email: `${tag}-t0@test.local`, currentPassword: PW }), /already used/, "email already in use is refused");
  await throws(d.updateAccount(home.id, { name: "x", email: `${tag}-h2@test.local`, phone: "" }), /keep a phone/, "homeowner can't remove their phone");
  await throws(d.changePassword(home.id, "wrong-password", "amber lantern meadow 7"), /incorrect/, "password change needs the current password");
  await throws(d.changePassword(home.id, PW, "password1234"), /too common/, "common new password refused");
  await d.changePassword(home.id, PW, "amber lantern meadow 7");
  await throws(d.changePassword(home.id, PW, "copper falcon river 9"), /incorrect/, "old password no longer works");

  // 7. WhatsApp
  ok(whatsappLink("07700 900123", "Hi Sam & co") === "https://wa.me/447700900123?text=Hi%20Sam%20%26%20co", "WhatsApp link uses international format and encodes the message");
  ok(canWhatsApp({ phone: "07700 900123", whatsappOptIn: true }) && !canWhatsApp({ phone: "0161 496 0000", whatsappOptIn: true }) && !canWhatsApp({ phone: "07700 900123", whatsappOptIn: false }), "WhatsApp only for opted-in mobiles");
  await d.updateAccount(home.id, { name: "Renamed Home", email: `${tag}-h2@test.local`, whatsappOptIn: false });
  ok((await prisma.user.findUniqueOrThrow({ where: { id: home.id } })).whatsappOptIn === false, "homeowner can opt out of WhatsApp");
  await d.updateTradeProfile(trades[3].id, { businessName: `${tag} Plumbing 3`, bio: "", trades: ["plumber"], radiusMiles: 15, yearsExperience: 3, postcode: "M1 1AA", phone: "07700 900888", whatsappOptIn: false });
  const tu = await prisma.user.findUniqueOrThrow({ where: { id: trades[3].id } });
  ok(tu.phone === "07700 900888" && tu.whatsappOptIn === false, "trade can set phone and opt out of WhatsApp");
  ok(!scanMessage("Happy to chat on WhatsApp", true).flagged && scanMessage("Cash only please", true).flagged, "mentioning WhatsApp is no longer flagged; payment red flags still are");

  // 8. security hardening (OWASP)
  ok(safeRedirectPath("/pro/leads?x=1") === "/pro/leads?x=1" && ["//evil.com", "/\\evil.com", "https://evil.com", "javascript:alert(1)", "/\tevil", ""].every((t) => safeRedirectPath(t, "FB") === "FB"), "redirects only to paths on this site");
  ok(!!passwordProblem("short") && !!passwordProblem("Password123") && !!passwordProblem("aaaaaaaaaaaa") && !!passwordProblem("samsmith-2026", { email: "samsmith@x.com" }) && !passwordProblem(PW), "password policy: length, common, repeated, contains email");
  await throws(d.registerUser({ role: "homeowner", name: "Weak", email: `${tag}-weak@test.local`, password: "qwerty123", postcode: "M1 1AA" }), /too common|at least/, "sign-up with a weak password refused");
  await throws(d.registerUser({ role: "admin" as never, name: "Evil", email: `${tag}-adm@test.local`, password: PW, postcode: "M1 1AA" }), /Invalid role/, "can't self-register as admin");
  const plain = await prisma.user.findUniqueOrThrow({ where: { id: home.id } });
  ok(!("passwordHash" in plain), "password hash omitted from queries by default");
  const auth = await d.authenticate(`${tag}-h2@test.local`, "amber lantern meadow 7");
  ok("user" in auth && !("passwordHash" in auth.user), "correct password signs in, without exposing the hash");
  ok("error" in (await d.authenticate(`${tag}-h2@test.local`, "wrong")) && "error" in (await d.authenticate(`nobody-${tag}@test.local`, "x")), "wrong password and unknown email both refused alike");
  const salt = "00112233445566778899aabbccddeeff";
  await prisma.user.update({ where: { id: trades[5].id }, data: { passwordHash: `${salt}:${scryptSync(PW, salt, 32).toString("hex")}` } });
  ok("user" in (await d.authenticate(`${tag}-t5@test.local`, PW)), "legacy-format password still signs in");
  const upgraded = await prisma.user.findUniqueOrThrow({ where: { id: trades[5].id }, omit: { passwordHash: false } });
  ok(upgraded.passwordHash.startsWith("scrypt$131072$") && !needsRehash(upgraded.passwordHash), "legacy hash upgraded to OWASP scrypt parameters on login");
  const rlKey = `${tag}-rl@test.local`;
  for (let i = 0; i < 8; i++) await hit("loginAccount", rlKey);
  await throws(hit("loginAccount", rlKey), /Too many attempts/, "9th login attempt in 15 minutes is throttled");
  ok(!(await prisma.rateLimit.findUnique({ where: { key: rlKey } })) && !!(await prisma.rateLimit.findUnique({ where: { key: sha256(`loginAccount:${rlKey}`) } })), "rate-limit keys are stored hashed");
  await reset("loginAccount", rlKey);
  ok(!(await prisma.rateLimit.findUnique({ where: { key: sha256(`loginAccount:${rlKey}`) } })), "rate limit resets after a successful login");
  await throws(d.createJob(home.id, { ...job, description: "x".repeat(6000) }), /too long/, "over-long job description refused");
  await throws(d.createJob(home.id, { ...job, budget: "<script>" }), /budget/, "unknown select values refused");
  await throws(d.sendMessage(home.id, "nope", "y".repeat(5000)), /too long/, "over-long message refused");
  await prisma.session.create({ data: { tokenHash: sha256(`${tag}-s1`), userId: trades[4].id, expiresAt: new Date(Date.now() + 864e5) } });
  await d.adminSetUserStatus(admin.id, trades[4].id, "suspended", "test suspension [test]");
  ok((await prisma.session.count({ where: { userId: trades[4].id } })) === 0, "suspending a user signs them out everywhere");
  await d.adminSetUserStatus(admin.id, trades[4].id, "active", "test [test]");

  // 8b. suspension: homeowners and trades, both directions
  await throws(d.adminSetUserStatus(admin.id, trades[4].id, "active", "again [test]"), /already active/, "reinstating an active account is refused");
  await throws(d.adminSetUserStatus(admin.id, admin.id, "suspended", "no [test]"), /Admins can't be suspended/, "admins can't be suspended");
  await throws(d.adminSetUserStatus(admin.id, trades[4].id, "suspended", "  "), /reason/i, "a reason is required");
  const sh = await d.registerUser({ role: "homeowner", name: "Suspend Home", email: `${tag}-sh@test.local`, password: PW, postcode: "M1 1AA" });
  await ev.confirmEmailToken((await ev.sendVerificationEmail(sh.id)).token);
  const sj = await d.createJob(sh.id, { ...job, title: "Hang a door [test]" });
  ok((await leadsForTrade(trades[3].id)).some((l) => l.job.id === sj.id), "a homeowner's job is a lead before suspension");
  const notifyWho = await d.adminSetUserStatus(admin.id, sh.id, "suspended", "fraud check [test]");
  ok(notifyWho.email === `${tag}-sh@test.local` && notifyWho.status === "suspended" && notifyWho.role === "homeowner", "suspension returns who to notify");
  ok(!(await leadsForTrade(trades[3].id)).some((l) => l.job.id === sj.id), "a suspended homeowner's jobs leave every trade's lead feed");
  await throws(d.startUnlock(trades[3].id, sj.id, "x"), /no longer available/, "a suspended homeowner's job can't be unlocked");
  ok(((await d.authenticate(`${tag}-sh@test.local`, PW)) as { error?: string }).error === "inactive", "a suspended homeowner can't sign in");
  await d.adminSetUserStatus(admin.id, sh.id, "active", "cleared [test]");
  ok((await leadsForTrade(trades[3].id)).some((l) => l.job.id === sj.id), "reinstating brings the jobs back");
  const tradeIds: string[] = trades.map((t: { id: string }) => t.id);
  await d.adminSetUserStatus(admin.id, trades[3].id, "suspended", "complaints [test]");
  ok(!(await searchTrades({ category: "plumber" })).some((t) => t.profile.user.id === tradeIds[3]), "a suspended trade leaves search");
  ok((await prisma.auditEvent.count({ where: { target: trades[3].id, action: "user.suspended" } })) === 1, "suspension is in the audit log");
  await d.adminSetUserStatus(admin.id, trades[3].id, "active", "resolved [test]");
  const sent = ((globalThis as { __testOutbox?: { to: string; subject: string; text: string }[] }).__testOutbox ??= []);
  const { sendAccountStatusNotice } = await import("../lib/security-alerts");
  await sendAccountStatusNotice({ email: `${tag}-sh@test.local`, name: "Suspend Home" }, { status: "suspended", role: "homeowner" });
  const notice = sent.at(-1);
  ok(notice?.subject.includes("suspended") && !notice.text.includes("fraud check"), "the suspension email doesn't reveal the internal reason");

  // 8c. Member IDs
  const ids = await prisma.tradeProfile.findMany({ where: { userId: { in: trades.map((t) => t.id) } }, select: { userId: true, memberId: true } });
  ok(ids.length === 6 && ids.every((x) => /^TMC-\d{6,}$/.test(x.memberId)), "every new trade gets a TMC- Member ID");
  ok(new Set(ids.map((x) => x.memberId)).size === 6, "Member IDs are unique");
  const num = (id: string) => Number(id.slice(4));
  const ordered = trades.map((t: { id: string }) => num(ids.find((x) => x.userId === t.id)!.memberId));
  ok(ordered.every((n, i) => i === 0 || n > ordered[i - 1]), "Member IDs go up in sign-up order");
  const byMember = await prisma.user.findMany({ where: { role: "trade", trade: { memberId: { contains: ids[0].memberId.toLowerCase(), mode: "insensitive" } } }, select: { id: true } });
  ok(byMember.length === 1 && byMember[0].id === ids[0].userId, "admin search finds a trade by Member ID");
  ok(!(await prisma.tradeProfile.findMany({ where: { userId: home.id } })).length, "homeowners don't get a Member ID");
  const memberToFind = ids.find((x) => x.userId === tradeIds[1])!.memberId;
  for (const q of [memberToFind, memberToFind.toLowerCase(), memberToFind.replace("-", ""), memberToFind.slice(4)]) {
    const hits = await searchTrades({ q });
    ok(hits.length === 1 && hits[0].profile.user.id === tradeIds[1], `public search finds a trade by Member ID typed as "${q}"`);
  }

  // 9. data protection (UK GDPR)
  const exp = await d.exportUserData(home.id);
  const json = JSON.stringify(exp);
  ok(exp.account.email === `${tag}-h2@test.local` && exp.jobs.length >= 1 && !json.includes("passwordHash") && !json.includes("scrypt$"), "data export has the user's data and never a password hash");
  const leaver = await d.registerUser({ role: "homeowner", name: "Leaving Home", email: `${tag}-leave@test.local`, password: PW, postcode: "M1 1AA", phone: "07700 900321" });
  erased.push(leaver.id);
  await ev.confirmEmailToken((await ev.sendVerificationEmail(leaver.id)).token);
  const lj = await d.createJob(leaver.id, { ...job, title: "Job before deletion [test]" });
  await d.startUnlock(trades[0].id, lj.id, "http://localhost:3000");
  await prisma.session.create({ data: { tokenHash: sha256(`${tag}-s2`), userId: leaver.id, expiresAt: new Date(Date.now() + 864e5) } });
  await throws(d.deleteAccount(leaver.id, "wrong password"), /incorrect/, "account deletion needs the password");
  await d.deleteAccount(leaver.id, PW);
  const gone = await prisma.user.findUniqueOrThrow({ where: { id: leaver.id } });
  ok(gone.status === "deleted" && gone.name === "Deleted user" && !gone.phone && !gone.email.includes(tag) && !gone.postcode, "deleted account is anonymised");
  ok((await prisma.session.count({ where: { userId: leaver.id } })) === 0 && "error" in (await d.authenticate(`${tag}-leave@test.local`, PW)), "deleted account is signed out and can't sign in");
  const lj2 = await prisma.job.findUniqueOrThrow({ where: { id: lj.id }, include: { unlocks: true } });
  ok(lj2.status === "cancelled" && lj2.description.startsWith("[removed") && lj2.unlocks.every((u) => u.status === "refunded"), "their open job is cancelled, text removed and the trade refunded");
  const j4 = await d.createJob(home.id, { ...job, title: "Job in progress [test]" });
  await d.startUnlock(trades[1].id, j4.id, "x");
  await d.submitQuote(trades[1].id, j4.id, quoteForm);
  await d.hireQuote(home.id, (await prisma.quote.findFirstOrThrow({ where: { jobId: j4.id } })).id);
  await throws(d.deleteAccount(trades[1].id, PW), /in progress/, "a trade with a job in progress can't delete until it's finished");
  const purged = await d.purgeExpiredData();
  ok(typeof purged.sessions === "number", "retention purge runs");

  // 12. password reset by email
  const rh = await d.registerUser({ role: "homeowner", name: "Reset Home", email: `${tag}-rh@test.local`, password: PW, postcode: "M1 1AA", phone: "07700 900654" });
  const waiting = await d.createJob(rh.id, { ...job, title: "Waiting until confirmed [test]" });
  ok((await pr.createPasswordReset(`${tag}-nobody@test.local`)) === null, "no reset link for an unknown address (and the page says the same either way)");
  const r1 = await pr.createPasswordReset(`  ${tag}-RH@test.local `);
  ok(!!r1 && r1.to === `${tag}-rh@test.local`, "reset link created for a known address (case and spaces ignored)");
  const r2 = (await pr.createPasswordReset(`${tag}-rh@test.local`))!;
  ok((await pr.inspectResetToken(r1!.token)).status === "invalid", "a newer reset link replaces the older one");
  ok((await pr.inspectResetToken(r2.token)).status === "valid", "the newest reset link is valid");
  ok((await prisma.emailToken.findFirstOrThrow({ where: { userId: rh.id, purpose: "reset" } })).expiresAt.getTime() - Date.now() <= 3600_000, "reset links last at most 1 hour");
  ok((await ev.inspectEmailToken(r2.token)).status === "invalid", "a reset link can't be used on the confirm-email page");
  await throws(ev.confirmEmailToken(r2.token), /isn't valid/, "or to confirm an email");
  const vlink = await ev.sendVerificationEmail(rh.id);
  await throws(pr.resetPassword(vlink.token, "brand new phrase 77"), /isn't valid/, "a confirm-email link can't reset a password");
  await throws(pr.resetPassword(r2.token, "password123"), /too common/, "the password policy applies to resets");
  ok((await pr.inspectResetToken(r2.token)).status === "valid", "a refused password doesn't use up the link");
  await prisma.session.create({ data: { tokenHash: sha256(`${tag}-rs`), userId: rh.id, expiresAt: new Date(Date.now() + 864e5) } });
  const racedReset = await Promise.allSettled([pr.resetPassword(r2.token, "brand new phrase 77"), pr.resetPassword(r2.token, "other new phrase 88")]);
  ok(racedReset.filter((x) => x.status === "fulfilled").length === 1, "two submissions racing: only one uses the link");
  const which = racedReset[0].status === "fulfilled" ? "brand new phrase 77" : "other new phrase 88";
  ok("user" in (await d.authenticate(`${tag}-rh@test.local`, which)) && "error" in (await d.authenticate(`${tag}-rh@test.local`, PW)), "the new password works and the old one doesn't");
  ok((await prisma.session.count({ where: { userId: rh.id } })) === 0, "a reset signs the account out everywhere");
  await throws(pr.resetPassword(r2.token, "third phrase here 99"), /already been used/, "a reset link works only once");
  const rhAfter = await prisma.user.findUniqueOrThrow({ where: { id: rh.id } });
  ok(!!rhAfter.emailVerifiedAt && (await leadsForTrade(trades[3].id)).some((l) => l.job.id === waiting.id), "using a reset link confirms the email and releases waiting jobs");
  const r3 = (await pr.createPasswordReset(`${tag}-rh@test.local`))!;
  await prisma.emailToken.updateMany({ where: { tokenHash: sha256(r3.token) }, data: { expiresAt: new Date(Date.now() - 1000) } });
  ok((await pr.inspectResetToken(r3.token)).status === "expired", "reset links expire");
  await throws(pr.resetPassword(r3.token, "fourth phrase here 11"), /expired/, "an expired reset link is refused");
  const r4 = (await pr.createPasswordReset(`${tag}-rh@test.local`))!;
  await prisma.user.update({ where: { id: rh.id }, data: { email: `${tag}-rh2@test.local` } });
  await throws(pr.resetPassword(r4.token, "fifth phrase here 22"), /isn't valid/, "a reset link stops working if the account's email changed");
  await prisma.user.update({ where: { id: rh.id }, data: { email: `${tag}-rh@test.local`, status: "suspended" } });
  ok((await pr.createPasswordReset(`${tag}-rh@test.local`)) === null, "no reset for suspended accounts");
  await prisma.user.update({ where: { id: rh.id }, data: { status: "active" } });
  ok((await prisma.auditEvent.count({ where: { actorId: rh.id, action: { in: ["auth.password_reset_requested", "auth.password_reset"] } } })) >= 2, "resets are audited");
  try { for (let i = 0; i < 4; i++) await hit("resetRequestEmail", `${tag}-r`); ok(false, "reset requests are rate limited"); } catch { ok(true, "reset requests are rate limited after 3 an hour per address"); }
  await reset("resetRequestEmail", `${tag}-r`);

  // 13. password change alerts
  const outbox = () => ((globalThis as { __testOutbox?: { to: string; subject: string; text: string }[] }).__testOutbox ??= []);
  outbox().length = 0;
  await sendPasswordChangedAlert({ email: `${tag}-al@test.local`, name: "Alert Person" }, { via: "profile", device: "Firefox on Windows", otherDevicesSignedOut: 2, at: new Date("2026-12-05T14:30:00Z") });
  const alert = outbox()[0];
  ok(alert?.to === `${tag}-al@test.local` && alert.subject === "Your password was changed", "a profile password change emails the account's address");
  ok(alert.text.includes("changed from your profile") && alert.text.includes("Firefox on Windows") && alert.text.includes("2 other devices were signed out") && alert.text.includes("14:30"), "the alert says how, when (UK time), from which device and how many devices were signed out");
  ok(alert.text.includes("/forgot-password") && alert.text.includes("support@trademanconnect.com"), "the alert explains what to do if it wasn't them");
  ok(!/brand new phrase|violet kettle/.test(alert.text) && !alert.text.includes("token="), "the alert never contains a password or a working link token");
  await sendPasswordChangedAlert({ email: `${tag}-al@test.local`, name: "Alert Person" }, { via: "reset", device: null });
  const resetAlert = outbox()[1];
  ok(resetAlert.text.includes("was reset using a link") && resetAlert.text.includes("signed out on every device") && resetAlert.text.includes("Unknown device"), "a reset sends its own wording");
  outbox().length = 0;

  // 14. two-factor alerts
  const who = { email: `${tag}-al@test.local`, name: "Alert Person" };
  await sendTwoFactorAlert(who, { kind: "enabled" }, { device: "Safari on iOS" });
  await sendTwoFactorAlert(who, { kind: "codes_regenerated" }, { device: "Chrome on macOS" });
  await sendTwoFactorAlert(who, { kind: "recovery_code_used", remaining: 2 }, { device: "Edge on Windows" });
  await sendTwoFactorAlert(who, { kind: "reset" });
  const [en, rg, ru, rs] = outbox();
  ok(outbox().length === 4 && outbox().every((m) => m.to === who.email), "each two-factor change emails the account's address");
  ok(en.subject === "Two-factor authentication is on" && en.text.includes("Safari on iOS") && en.text.includes("recovery codes"), "turning two-factor on sends an alert with the device");
  ok(rg.subject === "New two-factor recovery codes" && rg.text.includes("old recovery codes no longer work"), "new recovery codes send an alert");
  ok(ru.subject === "A recovery code was used to sign in" && ru.text.includes("2 recovery codes left") && ru.text.includes("Make new ones"), "signing in with a recovery code sends an alert with how many are left");
  ok(rs.subject === "Two-factor authentication was reset" && rs.text.includes("signed out on every device") && !rs.text.includes("Device:"), "a support reset sends an alert (no device: it was done on the server)");
  ok(outbox().every((m) => m.text.includes("support@trademanconnect.com") && m.text.includes("/forgot-password") && !/\b\d{6}\b/.test(m.text.replace(/\d{1,2}:\d{2}|20\d\d/g, ""))), "every alert says what to do if it wasn't them and contains no codes");
  outbox().length = 0;

  const nh = await d.registerUser({ role: "homeowner", name: "New Home", email: `${tag}-nh@test.local`, password: PW, postcode: "M1 1AA" });
  const nt = await d.registerUser({ role: "trade", name: "New Trade", email: `${tag}-nt@test.local`, password: PW, postcode: "M1 1AA", businessName: `${tag} New Plumbing`, trades: ["plumber"] });
  ok(!nh.emailVerifiedAt && !nt.emailVerifiedAt, "new accounts start unconfirmed");
  const notesBefore = await prisma.notification.count({ where: { userId: trades[3].id } });
  const hj = await d.createJob(nh.id, { ...job, title: "Unconfirmed homeowner job [test]" });
  ok((await prisma.notification.count({ where: { userId: trades[3].id } })) === notesBefore, "a job from an unconfirmed homeowner doesn't notify trades");
  ok(!(await leadsForTrade(trades[3].id)).some((l) => l.job.id === hj.id), "and isn't in any lead feed");
  await throws(d.startUnlock(trades[3].id, hj.id, "x"), /no longer available/, "and can't be unlocked");
  ok(!(await searchTrades({ q: `${tag} New Plumbing` })).length, "an unconfirmed trade doesn't appear in search");
  const nj = await d.createJob(home.id, { ...job, title: "Job for the new trade [test]" });
  await throws(d.startUnlock(nt.id, nj.id, "x"), /Confirm your email/, "an unconfirmed trade can't unlock leads");
  const first = await ev.sendVerificationEmail(nh.id);
  const second = await ev.sendVerificationEmail(nh.id);
  ok(first.sent && second.sent, "confirmation email is sent (development log)");
  ok((await ev.inspectEmailToken(first.token)).status === "invalid", "a newer link replaces the older one");
  ok((await ev.inspectEmailToken(second.token)).status === "valid", "the newest link is valid before use");
  const storedToken = await prisma.emailToken.findFirstOrThrow({ where: { userId: nh.id } });
  ok(storedToken.tokenHash === sha256(second.token) && storedToken.tokenHash !== second.token, "only the token's hash is stored");
  ok((await ev.confirmEmailToken(second.token)).jobsReleased === 1, "confirming releases the homeowner's waiting job");
  ok((await prisma.notification.count({ where: { userId: trades[3].id } })) > notesBefore && (await leadsForTrade(trades[3].id)).some((l) => l.job.id === hj.id), "trades are notified and see the job once confirmed");
  ok(!!(await prisma.user.findUniqueOrThrow({ where: { id: nh.id } })).emailVerifiedAt, "account is confirmed");
  await throws(ev.confirmEmailToken(second.token), /already been used/, "a link works only once");
  await throws(ev.sendVerificationEmail(nh.id), /already confirmed/, "no new link once confirmed");
  await throws(ev.confirmEmailToken("not-a-real-token"), /isn't valid/, "a made-up link is refused");
  const expiring = await ev.sendVerificationEmail(nt.id);
  await prisma.emailToken.updateMany({ where: { tokenHash: sha256(expiring.token) }, data: { expiresAt: new Date(Date.now() - 1000) } });
  ok((await ev.inspectEmailToken(expiring.token)).status === "expired", "links expire");
  await throws(ev.confirmEmailToken(expiring.token), /expired/, "an expired link is refused");
  const stale = await ev.sendVerificationEmail(nt.id);
  await prisma.user.update({ where: { id: nt.id }, data: { email: `${tag}-nt2@test.local` } });
  await throws(ev.confirmEmailToken(stale.token), /old email/, "a link only confirms the address it was sent to");
  await prisma.user.update({ where: { id: nt.id }, data: { email: `${tag}-nt@test.local` } });
  const race = await ev.sendVerificationEmail(nt.id);
  const raced = await Promise.allSettled([ev.confirmEmailToken(race.token), ev.confirmEmailToken(race.token)]);
  ok(raced.filter((r) => r.status === "fulfilled").length === 1, "two clicks racing: only one uses the link");
  ok((await searchTrades({ q: `${tag} New Plumbing` })).length === 1, "a confirmed trade appears in search");
  const taken = await ev.requestEmailChange(nt.id, `${tag}-nh-later@test.local`);
  await prisma.user.update({ where: { id: nh.id }, data: { email: `${tag}-nh-later@test.local` } });
  await throws(ev.confirmEmailToken(taken.token), /used by another account/, "an email change fails if the address was taken meanwhile");
  ok((await prisma.user.findUniqueOrThrow({ where: { id: nt.id } })).email === `${tag}-nt@test.local`, "and the account keeps its old address");
  try { for (let i = 0; i < 4; i++) await hit("verifyEmail", `${tag}-v`); ok(false, "resend is rate limited"); } catch { ok(true, "resend is rate limited after 3 an hour"); }
  await reset("verifyEmail", `${tag}-v`);
  await prisma.emailToken.create({ data: { tokenHash: sha256(`${tag}-old-link`), userId: nt.id, purpose: "verify", email: `${tag}-nt@test.local`, expiresAt: new Date(Date.now() - 864e5) } });
  const purgedTokens = await d.purgeExpiredData();
  ok(purgedTokens.emailTokens >= 1, "expired links are purged");

  const rfcSecret = totp.base32Encode(Buffer.from("12345678901234567890"));
  ok(totp.codeAt(rfcSecret, Math.floor(59 / 30)) === "287082" && totp.codeAt(rfcSecret, Math.floor(1111111109 / 30)) === "081804", "TOTP matches the RFC 6238 test vectors");
  const enc = totp.encryptSecret(rfcSecret);
  ok(!enc.includes(rfcSecret) && totp.decryptSecret(enc) === rfcSecret, "TOTP secret is encrypted at rest and decrypts");
  const tampered = enc.slice(0, -2) + (enc.endsWith("A") ? "BB" : "AA");
  await throws(Promise.resolve().then(() => totp.decryptSecret(tampered)), /.+/, "tampered secret is rejected (GCM auth tag)");
  ok(mfa.mfaRequiredFor({ role: "admin", totpEnabledAt: null }) && !mfa.mfaRequiredFor({ role: "homeowner", totpEnabledAt: null }), "two-factor is required for admins, optional for others");
  const tf = trades[5];
  const { secret, uri } = await mfa.beginEnrolment(tf.id, `${tag}-t5@test.local`);
  ok(uri.startsWith("otpauth://totp/TrademanConnect") && uri.includes(`secret=${secret}`), "enrolment returns an otpauth link");
  const stored = await prisma.user.findUniqueOrThrow({ where: { id: tf.id }, select: { totpSecret: true } });
  ok(stored.totpSecret !== null && !stored.totpSecret.includes(secret), "secret is stored encrypted");
  ok(!("totpSecret" in (await prisma.user.findUniqueOrThrow({ where: { id: tf.id } }))), "secret is omitted from queries by default");
  ok((await mfa.beginEnrolment(tf.id, "x")).secret === secret, "re-opening setup reuses the unconfirmed secret");
  await throws(mfa.confirmEnrolment(tf.id, "000000" === totp.codeAt(secret, totp.currentStep()) ? "111111" : "000000"), /didn't match/, "wrong setup code is refused");
  const prevStep = totp.currentStep() - 1;
  const codes = await mfa.confirmEnrolment(tf.id, totp.codeAt(secret, prevStep));
  ok(codes.length === 10 && new Set(codes).size === 10 && codes.every((c) => /^[a-z2-9]{5}-[a-z2-9]{5}$/.test(c)), "setup returns 10 distinct recovery codes");
  ok((await prisma.recoveryCode.findMany({ where: { userId: tf.id } })).every((r) => !codes.includes(r.codeHash) && r.codeHash.length === 64), "recovery codes are stored hashed");
  await throws(mfa.beginEnrolment(tf.id, "x"), /already set up/, "can't restart setup once on");
  await throws(mfa.verifySecondFactor(tf.id, totp.codeAt(secret, prevStep)), /isn't right/, "a code already used at setup can't be replayed");
  const nowCode = totp.codeAt(secret, totp.currentStep());
  ok((await mfa.verifySecondFactor(tf.id, nowCode)).method === "totp", "current authenticator code is accepted");
  await throws(mfa.verifySecondFactor(tf.id, nowCode), /isn't right/, "the same code can't be used twice");
  await throws(mfa.verifySecondFactor(tf.id, totp.codeAt(secret, totp.currentStep() + 5)), /isn't right/, "a code from the future is refused");
  const rc = await mfa.verifySecondFactor(tf.id, codes[0].toUpperCase().replace("-", " "));
  ok(rc.method === "recovery" && rc.remaining === 9, "recovery code works (case and separator don't matter), 9 left");
  await throws(mfa.verifySecondFactor(tf.id, codes[0]), /isn't right/, "a recovery code works only once");
  await throws(mfa.regenerateRecoveryCodes(tf.id, codes[1]), /isn't right/, "making new recovery codes needs an app code, not a recovery code");
  const fresh = await mfa.regenerateRecoveryCodes(tf.id, totp.codeAt(secret, totp.currentStep() + 1));
  await throws(mfa.verifySecondFactor(tf.id, codes[2]), /isn't right/, "old recovery codes stop working after regenerating");
  ok(fresh.length === 10, "regenerating returns 10 new codes");
  ok((await prisma.auditEvent.count({ where: { actorId: tf.id, action: { in: ["auth.2fa_enabled", "auth.2fa_failed", "auth.2fa_recovery_used", "auth.2fa_recovery_regenerated"] } } })) >= 4, "two-factor events are audited");
  await prisma.session.create({ data: { tokenHash: sha256(`${tag}-s`), userId: tf.id, expiresAt: new Date(Date.now() + 864e5) } });
  await mfa.resetTwoFactor(tf.id, admin.id, "test");
  const afterReset = await prisma.user.findUniqueOrThrow({ where: { id: tf.id }, select: { totpSecret: true, totpEnabledAt: true } });
  ok(!afterReset.totpSecret && !afterReset.totpEnabledAt && (await prisma.recoveryCode.count({ where: { userId: tf.id } })) === 0 && (await prisma.session.count({ where: { userId: tf.id } })) === 0, "reset clears two-factor, recovery codes and sessions");
  await prisma.auditEvent.deleteMany({ where: { target: tf.id, action: "auth.2fa_reset" } });
  try { await hit("mfa", `${tag}-u`); for (let i = 0; i < 5; i++) await hit("mfa", `${tag}-u`); ok(false, "two-factor attempts are rate limited"); } catch { ok(true, "two-factor attempts are rate limited after 5"); }
  await reset("mfa", `${tag}-u`);

  // 15. postcodes (Code-Point Open districts) and skill-first matching
  ok(normalisePostcode("m146hg") === "M14 6HG" && normalisePostcode(" sw11 ") === "SW11" && outwardCode("EC1A 1BB") === "EC1A", "postcodes normalise; outward code extracted");
  ok(isKnownPostcode("LS6 1AB") && isKnownPostcode("SW11") && !isKnownPostcode("ZZ1 1ZZ") && !isKnownPostcode("BT1 1AA") && !isKnownPostcode("hello"), "known GB districts accepted; unknown, Northern Ireland and junk refused");
  ok(distanceMiles("M1 4BT", "M1 1AA") === 1 && distanceMiles("M1 4BT", "M14 6HG") === 2 && Math.abs(distanceMiles("M1 1AA", "LS6 1AB")! - 36.2) < 1 && distanceMiles("M1 1AA", "ZZ1 1ZZ") === null, "distances come from district centres");
  await throws(d.createJob(home.id, { ...job, postcode: "ZZ1 1ZZ" }), /valid UK postcode/, "job in an unknown district refused");
  ok(isSkillOf("plumber:leaks", "plumber") && !isSkillOf("plumber:leaks", "electrician") && !isSkillOf("plumber:nope", "plumber") && skillLabel("plumber:leaks") === "Leaks & burst pipes", "skills belong to one trade");
  await throws(d.createJob(home.id, { ...job, skill: "electrician:rewire" }), /matches the trade/, "a job's skill must be in its trade");

  const sk: Awaited<ReturnType<typeof d.registerUser>>[] = [];
  for (let i = 0; i < 5; i++) sk.push(await d.registerUser({ role: "trade", name: `Skill ${i}`, email: `${tag}-sk${i}@test.local`, password: PW, postcode: "M1 4BT", businessName: `${tag} Skilled ${i}`, trades: ["plumber"] }));
  for (const u of sk) await ev.confirmEmailToken((await ev.sendVerificationEmail(u.id)).token);
  const profile = (id: string, extra: Partial<Parameters<typeof d.updateTradeProfile>[1]>) =>
    d.updateTradeProfile(id, { businessName: "Skilled", bio: "", trades: ["plumber"], radiusMiles: 15, yearsExperience: 3, postcode: "M1 4BT", ...extra });
  await profile(sk[0].id, { trades: ["plumber", "tiler"], skills: ["plumber:leaks", "plumber:drains", "tiler:floor", "electrician:rewire", "nonsense"] });
  ok(JSON.stringify((await prisma.tradeProfile.findUniqueOrThrow({ where: { userId: sk[0].id } })).skills) === JSON.stringify(["plumber:leaks", "plumber:drains", "tiler:floor"]), "only real skills of the chosen trades are saved");
  await profile(sk[0].id, { trades: ["plumber"] });
  ok(!(await prisma.tradeProfile.findUniqueOrThrow({ where: { userId: sk[0].id } })).skills.includes("tiler:floor"), "unticking a trade drops its skills");
  await profile(sk[1].id, { skills: ["plumber:leaks"] });
  await profile(sk[2].id, { skills: ["plumber:leaks", "plumber:bathroom"] });
  await profile(sk[3].id, { skills: [] }); // plumber, no skills
  await profile(sk[4].id, { postcode: "LS6 1AB", radiusMiles: 15 }); // Leeds: out of range of Manchester at 15 miles

  const notified = async (userId: string, jobId: string) => (await prisma.notification.count({ where: { userId, href: `/pro/leads/${jobId}` } })) > 0;
  const leak = await d.createJob(home.id, { ...job, title: "Burst pipe under the sink [test]", skill: "plumber:leaks", postcode: "M14 6HG" });
  const leakRow = await prisma.job.findUniqueOrThrow({ where: { id: leak.id } });
  ok(!!leakRow.skillOnlyUntil && leakRow.skillOnlyUntil.getTime() > Date.now() + 23 * 3600_000, "3+ skilled trades nearby: job is kept to them for 24 hours");
  ok((await notified(sk[0].id, leak.id)) && (await notified(sk[1].id, leak.id)) && (await notified(sk[2].id, leak.id)) && !(await notified(sk[3].id, leak.id)), "only trades with the skill are told at first");
  ok((await prisma.notification.findFirstOrThrow({ where: { userId: sk[0].id, href: `/pro/leads/${leak.id}` } })).text.includes("matches your skills"), "their alert says it matches their skills");
  ok(!(await leadsForTrade(sk[3].id)).some((l) => l.job.id === leak.id), "trades without the skill don't see it in their feed yet");
  const feed0 = await leadsForTrade(sk[0].id);
  ok(feed0.some((l) => l.job.id === leak.id && l.skillMatch) && feed0[0].skillMatch, "skilled trades see it, flagged and listed first");
  await throws(d.startUnlock(sk[3].id, leak.id, "http://localhost:3000"), /specialists/, "a trade without the skill can't unlock it during the window");
  ok(!(await notified(sk[4].id, leak.id)), "a trade whose radius doesn't reach is never told");

  await d.releaseSkillLeads();
  ok(!(await notified(sk[3].id, leak.id)), "nothing is released before the window ends");
  const later = new Date(Date.now() + 25 * 3600_000);
  const rel = await d.releaseSkillLeads(later);
  ok(rel.jobs >= 1 && (await notified(sk[3].id, leak.id)) && !(await notified(sk[4].id, leak.id)), "after 24 hours the rest of the trade in range is told");
  ok((await prisma.notification.count({ where: { userId: sk[0].id, href: `/pro/leads/${leak.id}` } })) === 1, "skilled trades aren't told twice");
  const again = await d.releaseSkillLeads(later);
  ok(!(await prisma.notification.count({ where: { userId: sk[3].id, href: `/pro/leads/${leak.id}` } }) > 1) && again.notified === 0, "releasing again does nothing");
  await prisma.job.update({ where: { id: leak.id }, data: { skillOnlyUntil: new Date(Date.now() - 1000) } });
  ok((await leadsForTrade(sk[3].id)).some((l) => l.job.id === leak.id && !l.skillMatch), "once the window ends, every plumber in range sees it");

  const drain = await d.createJob(home.id, { ...job, title: "Blocked outside drain [test]", skill: "plumber:drains" });
  ok(!(await prisma.job.findUniqueOrThrow({ where: { id: drain.id } })).skillOnlyUntil && (await notified(sk[3].id, drain.id)) && (await notified(sk[0].id, drain.id)), "fewer than 3 skilled trades: the whole trade is told straight away");
  ok((await leadsForTrade(sk[3].id)).some((l) => l.job.id === drain.id), "and it's in everyone's feed");

  await profile(sk[4].id, { postcode: "LS6 1AB", radiusMiles: 40 });
  const far = await d.createJob(home.id, { ...job, title: "Dripping bath tap [test]" });
  ok((await notified(sk[4].id, far.id)) && (await leadsForTrade(sk[4].id)).some((l) => l.job.id === far.id && l.distance! > 30), "a wider radius reaches a job 36 miles away");

  const found = await searchTrades({ category: "plumber", skill: "plumber:leaks", postcode: "M1 4BT" });
  ok(found.some((c) => c.user.id === sk[1].id) && !found.some((c) => c.user.id === sk[3].id), "search can filter by specialism");

  // 16. job photos: cleaning, contact-detail blurring and who sees which copy
  const W = (text: string, x: number) => ({ text, bbox: { x0: x, y0: 10, x1: x + text.length * 10, y1: 30 } });
  const line = (...t: string[]) => { let x = 0; return { words: t.map((w) => { const r = W(w, x); x += w.length * 10 + 10; return r; }) }; };
  const kinds = (l: ReturnType<typeof line>) => findSensitiveText([l]).map((f) => f.kind);
  ok(kinds(line("Call", "07700", "900123")).includes("phone") && kinds(line("Tel:", "O77OO", "9OO123")).includes("phone") && kinds(line("+44", "(0)161", "496", "0000")).includes("phone"), "phone numbers found, even with O read for 0");
  ok(kinds(line("info@smith.co.uk")).includes("email") && kinds(line("jo", "@", "gmail.com")).includes("email") && kinds(line("www.smithplumbing.co.uk")).includes("website"), "emails (even split by OCR) and web addresses found");
  ok(kinds(line("AB12", "CDE")).includes("plate") && kinds(line("ab12cde")).includes("plate") && kinds(line("Leeds", "LS6", "1AB")).includes("postcode"), "number plates and postcodes found");
  ok(kinds(line("Boiler", "pressure", "low", "24", "kW", "since", "2019")).length === 0, "ordinary text isn't blurred");
  const call = findSensitiveText([line("Call", "07700", "900123")])[0];
  ok(call.box.x0 === 50 && call.box.x1 > 120, "only the matching words are covered, not the whole line");

  const svgPhoto = (body: string) => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800"><rect width="100%" height="100%" fill="#e3e6ea"/>${body}</svg>`));
  const contactPhoto = await svgPhoto(`<rect x="60" y="60" width="800" height="300" fill="#fff"/><text x="90" y="150" font-family="Arial" font-size="48" fill="#111">Call 07700 900123</text><text x="90" y="230" font-family="Arial" font-size="40" fill="#111">jo@smithplumbing.co.uk</text><rect x="300" y="500" width="460" height="120" fill="#f5d000"/><text x="330" y="595" font-family="Arial" font-size="90" font-weight="bold">AB12 CDE</text>`)
    .jpeg().withMetadata({ exif: { IFD0: { Make: "TestCam", Model: "GPS-Phone" } } }).toBuffer();
  const cleanPhoto = await svgPhoto(`<circle cx="600" cy="400" r="200" fill="#9ab"/><text x="420" y="720" font-family="Arial" font-size="40">Leaking pipe under sink</text>`).png().toBuffer();
  const pc = await processPhoto(contactPhoto, "test.jpg");
  ok(["phone", "email", "plate"].every((k) => pc.redactions.includes(k as never)), `contact details and plate detected in a photo (${pc.redactions.join(", ")})`);
  ok(!(await sharp(pc.original).metadata()).exif && !(await sharp(pc.blurred).metadata()).exif, "hidden metadata (EXIF) removed from both copies");
  ok(!pc.original.equals(pc.blurred) && pc.width === 1200, "a blurred copy is made alongside the clean original");
  const ocrBack = findSensitiveText(await readText(await sharp(pc.blurred).greyscale().normalise().png().toBuffer()));
  ok(!ocrBack.some((f) => f.kind === "phone" || f.kind === "plate"), "the blurred copy can't be read back by OCR");
  const pn = await processPhoto(cleanPhoto, "clean.png");
  ok(pn.redactions.length === 0 && pn.original.equals(pn.blurred), "a photo with no contact details is left as it is");
  const big = await sharp({ create: { width: 4000, height: 3000, channels: 3, background: "#888" } }).jpeg().toBuffer();
  ok((await processPhoto(big, "big.jpg")).width === 1600, "large photos are resized to 1600px");
  await throws(processPhoto(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>"), "evil.svg"), /JPEG, PNG or WebP/, "SVG (which can carry scripts) is refused");
  await throws(processPhoto(Buffer.from("not an image at all"), "notes.txt"), /isn't an image/, "a non-image file is refused");
  await throws(processUploads(Array.from({ length: 7 }, () => new File([cleanPhoto], "a.png"))), /up to 6 photos/, "at most 6 photos per job");

  const pjob = await d.createJob(home.id, { ...job, title: "Leaking pipe, photos attached [test]", photos: [pc, pn] });
  const savedPhotos = await prisma.jobPhoto.findMany({ where: { jobId: pjob.id }, orderBy: { position: "asc" } });
  ok(savedPhotos.length === 2 && savedPhotos[0].redactions.includes("phone") && savedPhotos[1].position === 1, "photos are stored with the job, in order");
  const elec = await d.registerUser({ role: "trade", name: "Photo Sparky", email: `${tag}-el@test.local`, password: PW, postcode: "M1 4BT", businessName: `${tag} Sparks`, trades: ["electrician"] });
  await ev.confirmEmailToken((await ev.sendVerificationEmail(elec.id)).token);
  const other = await d.registerUser({ role: "homeowner", name: "Nosy Neighbour", email: `${tag}-nosy@test.local`, password: PW, postcode: "M1 1AA" });
  const as = (u: { id: string; role: string }) => u;
  const ph = savedPhotos[0].id;
  ok((await photoVariantFor(as(home), ph)) === "original" && (await photoVariantFor(as(home), ph, "blurred")) === "blurred" && (await photoVariantFor(as(admin), ph)) === "original", "homeowner and admins see the original (and can preview the trade view)");
  ok((await photoVariantFor(as(sk[3]), ph)) === "blurred" && (await photoVariantFor(as(sk[3]), ph, "original" as never)) === "blurred", "a trade with the lead sees the blurred copy, and can't ask for the original");
  ok((await photoVariantFor(as(elec), ph)) === null && (await photoVariantFor(as(other), ph)) === null && (await photoVariantFor(null, ph)) === null && (await photoVariantFor(as(home), "nope")) === null, "other trades, other homeowners and visitors see nothing");
  await d.startUnlock(sk[3].id, pjob.id, "http://localhost:3000");
  ok((await photoVariantFor(as(sk[3]), ph)) === "original", "after unlocking, the trade sees the original");
  await throws(d.addJobPhotos(home.id, pjob.id, [pn, pn, pn, pn, pn]), /up to 6 photos/, "adding photos can't go over 6 per job");
  await throws(d.addJobPhotos(other.id, pjob.id, [pn]), /not found/, "nobody else can add photos to a job");
  ok((await d.addJobPhotos(home.id, pjob.id, [pn])) === 1 && (await prisma.jobPhoto.count({ where: { jobId: pjob.id } })) === 3, "the homeowner can add photos later");
  await throws(d.removeJobPhoto(other.id, ph), /not found/, "nobody else can remove a photo");
  await d.removeJobPhoto(home.id, ph);
  ok((await prisma.jobPhoto.count({ where: { id: ph } })) === 0, "the homeowner can remove a photo");
  const exported = await d.exportUserData(home.id);
  ok(exported.jobs.find((j) => j.id === pjob.id)!.photos.length === 2 && !!exported.jobs.find((j) => j.id === pjob.id)!.photos[0].jpegBase64, "photos are included in the data export");

  // 17. verification documents: ID type, encrypted images, access, review and retention
  const idImg = await sharp({ create: { width: 1200, height: 800, channels: 3, background: "#cde" } }).jpeg().withMetadata({ exif: { IFD0: { Make: "IDCam" } } }).toBuffer();
  const asFile = (b: Buffer, n = "id.jpg") => new File([new Uint8Array(b)], n, { type: "image/jpeg" });
  const { documents: docs } = await processDocuments([asFile(idImg), asFile(idImg)]);
  ok(docs.length === 2 && docs[0].data[0] === 1 && !docs[0].data.subarray(0, 64).includes(Buffer.from([0xff, 0xd8, 0xff])), "document images are encrypted before storage");
  const plainDoc = decryptBytes(docs[0].data, documentKey());
  ok(plainDoc[0] === 0xff && plainDoc[1] === 0xd8 && !(await sharp(plainDoc).metadata()).exif, "decrypted image is a clean JPEG with no metadata");
  await throws(processDocuments([asFile(idImg), asFile(idImg), asFile(idImg)]), /up to 2 images/, "at most 2 images per document");
  await throws(processDocuments([asFile(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"), "x.svg")]), /JPEG, PNG or WebP/, "SVG documents are refused");

  const vt = sk[0];
  const idItem = await prisma.verification.findFirstOrThrow({ where: { tradeId: vt.id, kind: "id" } });
  const insItem = await prisma.verification.findFirstOrThrow({ where: { tradeId: vt.id, kind: "insurance" } });
  await throws(d.submitVerification(vt.id, { kind: "id", itemId: idItem.id, documents: docs }), /type of photo ID/, "photo ID needs its type");
  await throws(d.submitVerification(vt.id, { kind: "id", itemId: idItem.id, docType: "library_card", documents: docs }), /type of photo ID/, "only listed ID types are accepted");
  await throws(d.submitVerification(vt.id, { kind: "id", itemId: idItem.id, docType: "passport" }), /Upload a photo of your ID/, "photo ID needs an image");
  await d.submitVerification(vt.id, { kind: "id", itemId: idItem.id, docType: "passport", reference: "123456789", label: "Hacked label", documents: docs });
  const idAfter = await prisma.verification.findUniqueOrThrow({ where: { id: idItem.id }, include: { documents: true } });
  ok(idAfter.status === "pending" && idAfter.docType === "passport" && idAfter.documents.length === 2 && idAfter.label === "Photo ID" && idAfter.reference === null, "ID submitted with its type and images; label fixed, document number not stored");
  await throws(d.submitVerification(vt.id, { kind: "insurance", itemId: insItem.id, expiresAt: "2099-01-01" }), /insurance certificate/, "insurance needs an image");
  await throws(d.submitVerification(vt.id, { kind: "insurance", itemId: idItem.id, expiresAt: "2099-01-01", documents: docs.slice(0, 1) }), /not found/, "an item can't be resubmitted as another kind");
  await d.submitVerification(vt.id, { kind: "insurance", itemId: insItem.id, expiresAt: "2099-01-01", reference: "POL-1", documents: docs.slice(0, 1) });
  ok((await prisma.verificationDocument.count({ where: { verificationId: insItem.id } })) === 1, "insurance submitted with its certificate image");
  await d.submitVerification(vt.id, { kind: "qualification", label: "Gas Safe [test]", reference: "GS-1" });
  ok((await prisma.verification.count({ where: { tradeId: vt.id, kind: "qualification", label: "Gas Safe [test]" } })) === 1, "qualifications can be submitted without an image");
  await d.submitVerification(vt.id, { kind: "id", itemId: idItem.id, docType: "driving_licence", documents: docs.slice(0, 1) });
  const idDocs = await prisma.verificationDocument.findMany({ where: { verificationId: idItem.id } });
  ok(idDocs.length === 1, "resubmitting replaces the earlier images");

  const docId = idDocs[0].id;
  ok(!!(await readDocument(as(vt), docId)) && (await readDocument(as(sk[1]), docId)) === null && (await readDocument(as(home), docId)) === null && (await readDocument(null, docId)) === null, "only the trade who uploaded a document can open it (not other trades, homeowners or visitors)");
  const viewsBefore = await prisma.auditEvent.count({ where: { action: "verification.document_viewed", target: vt.id } });
  ok(!!(await readDocument(as(admin), docId)) && (await prisma.auditEvent.count({ where: { action: "verification.document_viewed", target: vt.id } })) === viewsBefore + 1, "admins can open it, and each view is audited");
  await prisma.auditEvent.deleteMany({ where: { action: "verification.document_viewed", target: vt.id } });

  await d.adminReviewVerification(admin.id, vt.id, idItem.id, "approved");
  const reviewed = await prisma.verification.findUniqueOrThrow({ where: { id: idItem.id } });
  ok(reviewed.status === "approved" && !!reviewed.reviewedAt, "approval records when it was reviewed");
  await throws(d.adminReviewVerification(admin.id, vt.id, idItem.id, "rejected", "late"), /already been reviewed/, "an item can't be reviewed twice");
  const exportedTrade = await d.exportUserData(vt.id);
  ok(!!exportedTrade.tradeProfile?.verifications.find((v) => v.kind === "id")?.documents[0]?.jpegBase64, "document images are included in the trade's data export");
  await d.purgeExpiredData();
  ok((await prisma.verificationDocument.count({ where: { verificationId: idItem.id } })) === 1, "images are kept for 30 days after review");
  await prisma.verification.update({ where: { id: idItem.id }, data: { reviewedAt: new Date(Date.now() - 31 * 864e5) } });
  const purgedDocs = await d.purgeExpiredData();
  ok(purgedDocs.documents >= 1 && (await prisma.verificationDocument.count({ where: { verificationId: idItem.id } })) === 0 && (await prisma.verification.findUniqueOrThrow({ where: { id: idItem.id } })).status === "approved", "after 30 days the images are deleted but the verified result stays");

  // 18. insurance PDFs: rendered to page images, the PDF itself never kept
  const asPdf = (b: Buffer, n = "policy.pdf") => new File([new Uint8Array(b)], n, { type: "application/pdf" });
  const certPdf = makePdf([["CERTIFICATE OF INSURANCE", "Public Liability 2,000,000 GBP"]], { javascript: true });
  const onePage = await processDocuments([asPdf(certPdf)], { allowPdf: true });
  const page1 = decryptBytes(onePage.documents[0].data, documentKey());
  ok(onePage.documents.length === 1 && onePage.pdfPagesDropped === 0 && page1[0] === 0xff && page1[1] === 0xd8 && !page1.includes(Buffer.from("JavaScript")), "an insurance PDF becomes a clean JPEG of its page (its embedded script is dropped)");
  ok(onePage.documents[0].height >= 2000, "PDF pages are rendered large enough to read");
  const longPdf = makePdf(Array.from({ length: 6 }, (_, k) => [`Policy page ${k + 1}`]));
  const firstFour = await processDocuments([asPdf(longPdf)], { allowPdf: true });
  ok(firstFour.documents.length === 4 && firstFour.pdfPagesDropped === 2, "a long PDF keeps its first 4 pages and says how many were left out");
  await d.submitVerification(vt.id, { kind: "insurance", itemId: insItem.id, expiresAt: "2099-01-01", documents: firstFour.documents });
  ok((await prisma.verificationDocument.count({ where: { verificationId: insItem.id } })) === 4, "insurance can be submitted as PDF pages");
  await throws(d.submitVerification(vt.id, { kind: "id", itemId: idItem.id, docType: "passport", documents: firstFour.documents }), /up to 2 images/, "other documents still take at most 2 images");
  await throws(processDocuments([asPdf(certPdf)]), /only be used for insurance/, "PDFs are refused for photo ID and qualifications");
  await throws(processDocuments([asPdf(certPdf), asFile(idImg)], { allowPdf: true }), /either one PDF or up to 2 photos/, "a PDF can't be mixed with photos");
  await throws(processDocuments([asPdf(Buffer.from("%PDF-1.7\nthis is not really a pdf"))], { allowPdf: true }), /isn't a PDF we can read/, "a broken PDF is refused");
  await throws(processDocuments([asPdf(Buffer.concat([certPdf, Buffer.alloc(5 * 1024 * 1024)]))], { allowPdf: true }), /too large/, "PDFs over 4 MB are refused");

  await cleanup();
async function cleanup() {
  const users = (await prisma.user.findMany({ where: { OR: [{ email: { endsWith: "@test.local" } }, { id: { in: erased } }] }, select: { id: true } })).map((u) => u.id);
  const jobs = (await prisma.job.findMany({ where: { homeownerId: { in: users } }, select: { id: true } })).map((j) => j.id);
  const disputes = (await prisma.dispute.findMany({ where: { jobId: { in: jobs } }, select: { id: true } })).map((x) => x.id);
  const unl = (await prisma.unlock.findMany({ where: { jobId: { in: jobs } }, select: { id: true } })).map((u) => u.id);
  await prisma.$transaction([
    prisma.message.deleteMany({ where: { thread: { jobId: { in: jobs } } } }),
    prisma.thread.deleteMany({ where: { jobId: { in: jobs } } }),
    prisma.quote.deleteMany({ where: { jobId: { in: jobs } } }),
    prisma.unlock.deleteMany({ where: { jobId: { in: jobs } } }),
    prisma.notification.deleteMany({ where: { OR: [{ userId: { in: users } }, ...jobs.map((id) => ({ href: { contains: id } })), { text: { contains: "[test]" } }] } }),
    prisma.auditEvent.deleteMany({ where: { OR: [{ target: { in: [...jobs, ...unl, ...disputes, ...users] } }, { actorId: { in: users } }] } }),
    prisma.job.deleteMany({ where: { id: { in: jobs } } }),
    prisma.tradeProfile.deleteMany({ where: { userId: { in: users } } }),
    prisma.user.deleteMany({ where: { id: { in: users } } }),
  ]);
}
  ok((await prisma.user.count({ where: { email: { startsWith: tag } } })) === 0, "cleanup removed test data");
  console.log(`\n${pass} passed, ${failN} failed`);
  process.exit(failN ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
