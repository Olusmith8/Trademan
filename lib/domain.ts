import "server-only";
import { Prisma } from "@prisma/client";
import { inTx, prisma, type Tx } from "./prisma";
import { dummyHash, hashPassword, needsRehash, randomToken, verifyPassword } from "./auth-crypto";
import { LIMITS, clean, passwordProblem } from "./security";
import { normalisePhone } from "./phone";
import { scanMessage } from "./moderation";
import { distanceMiles, isKnownPostcode, normalisePostcode } from "./postcodes";
import { BUDGETS, CATEGORIES, CHECKOUT_HOLD_MINUTES, PROPERTY_TYPES, TIMINGS, COMPLETION_CONFIRM_DAYS, MAX_UNLOCKS_PER_JOB, STALE_UNLOCK_DAYS, UNLOCK_PRICE_PENCE, MAX_JOB_PHOTOS, ID_TYPES, MAX_DOCUMENT_IMAGES, MAX_PDF_PAGES, DOCUMENT_RETENTION_DAYS, SKILL_FIRST_HOURS, SKILL_FIRST_MIN, categoryName, isSkillOf, skillLabel, unlockPriceLabel } from "./catalog";
import { createUnlockCheckout, expireCheckout, paidCheckout, paymentsLive, refundPayment } from "./payments";
import type { ProcessedPhoto } from "./job-photos";
import type { StoredDocument } from "./verification-docs";
import { decryptBytes, documentKey } from "./encryption";
import type { Job, Role, Unlock, User, UserStatus, VerificationKind } from "./types";

/**
 * Domain services: every business rule lives here so pages and server actions stay thin.
 * Each mutation runs in a Postgres transaction and throws DomainError on rule violations.
 */
export class DomainError extends Error {}
const fail = (msg: string): never => { throw new DomainError(msg); };

/** Clean a free-text field and enforce its maximum length (OWASP: validate and bound every input). */
const text = (v: string, max: number, what: string) => {
  const t = clean(v ?? "");
  if (t.length > max) fail(`${what} is too long (maximum ${max.toLocaleString("en-GB")} characters)`);
  return t;
};
/** A whole number within [min, max], or a DomainError. */
const bounded = (v: number, min: number, max: number, msg: string) => (Number.isFinite(v) && v >= min && v <= max ? v : fail(msg));
const validEmail = (raw: string) => {
  const email = clean(raw).toLowerCase();
  if (email.length > LIMITS.email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail("Please enter a valid email");
  return email;
};
export const checkPassword = (password: string, ctx: { email?: string; name?: string }) => { const p = passwordProblem(password, ctx); if (p) fail(p); };

const OPEN_STATES = ["open", "shortlisting"] as const;
const isOpen = (j: Job) => (OPEN_STATES as readonly string[]).includes(j.status);
const dateOnly = (s: string) => new Date(`${s}T00:00:00.000Z`);
const todayUtc = () => dateOnly(new Date().toISOString().slice(0, 10));

// ---------- helpers ----------
export async function notify(db: Tx, userId: string, text: string, href: string) {
  await db.notification.create({ data: { userId, text, href } });
}
export async function audit(db: Tx, actorId: string, action: string, target: string, detail?: string) {
  await db.auditEvent.create({ data: { actorId, action, target, detail } });
}
async function notifyAdmins(db: Tx, text: string, href: string) {
  const admins = await db.user.findMany({ where: { role: "admin", status: "active" }, select: { id: true } });
  if (admins.length) await db.notification.createMany({ data: admins.map((a) => ({ userId: a.id, text, href })) });
}
async function getJob(db: Tx, jobId: string) {
  return (await db.job.findUnique({ where: { id: jobId } })) ?? fail("Job not found");
}
async function ownJob(db: Tx, userId: string, jobId: string) {
  const j = await getJob(db, jobId);
  if (j.homeownerId !== userId) fail("You don't own this job");
  return j;
}
async function getQuote(db: Tx, quoteId: string) {
  return (await db.quote.findUnique({ where: { id: quoteId }, include: { job: true } })) ?? fail("Quote not found");
}
async function ensureThread(db: Tx, j: Job, tradeId: string) {
  return db.thread.upsert({
    where: { jobId_tradeId: { jobId: j.id, tradeId } },
    create: { jobId: j.id, homeownerId: j.homeownerId, tradeId },
    update: {},
  });
}
// ---------- unlock payments ----------
/** Unlocks that use up one of the job's slots: paid or refunded ones, plus checkouts still within their hold window. */
export const consumedUnlocksWhere = (jobId: string): Prisma.UnlockWhereInput => ({
  jobId,
  OR: [{ status: { in: ["paid", "refunded"] } }, { status: "pending", createdAt: { gt: new Date(Date.now() - CHECKOUT_HOLD_MINUTES * 60_000) } }],
});
const hasPaidUnlock = (db: Tx, jobId: string, tradeId: string) => db.unlock.count({ where: { jobId, tradeId, status: "paid" } }).then((n) => n > 0);

/**
 * Step 1 of a refund, inside the caller's transaction: atomically claim paid unlocks as refunded so they can only
 * be refunded once. Step 2 (executeRefunds) talks to the provider after commit.
 */
async function claimRefunds(db: Tx, where: Prisma.UnlockWhereInput, reason: string) {
  const candidates = await db.unlock.findMany({ where: { ...where, status: "paid" }, include: { job: { select: { title: true } } } });
  const claimed: Unlock[] = [];
  for (const u of candidates) {
    const { count } = await db.unlock.updateMany({ where: { id: u.id, status: "paid" }, data: { status: "refunded", refundReason: reason, refundedAt: new Date() } });
    if (!count) continue;
    claimed.push(u);
    await notify(db, u.tradeId, `${unlockPriceLabel} refunded for “${u.job.title}”: ${reason}`, "/pro/payments");
  }
  return claimed;
}

/** Send claimed refunds to the provider. Failures are recorded on the unlock for an admin retry, never thrown. */
export async function executeRefunds(unlocks: Pick<Unlock, "id" | "provider" | "paymentRef">[]) {
  for (const u of unlocks) {
    try {
      const refundRef = u.provider === "stripe" && u.paymentRef ? await refundPayment(u.paymentRef, u.id) : "demo";
      await prisma.unlock.update({ where: { id: u.id }, data: { refundRef, refundError: null } });
    } catch (e) {
      await prisma.unlock.update({ where: { id: u.id }, data: { refundError: (e as Error).message.slice(0, 500) } });
    }
  }
}

/**
 * Trade buys a lead. Reserves a slot (pending) in a SERIALIZABLE transaction so two trades can't both take the last
 * one, then sends them to Stripe Checkout — or, in demo mode, confirms immediately.
 */
export async function startUnlock(tradeId: string, jobId: string, origin: string): Promise<{ redirect: string }> {
  const { unlock, job, email, previousCheckout } = await inTx(async (tx) => {
    const job = await getJob(tx, jobId);
    const t = (await tx.tradeProfile.findUnique({ where: { userId: tradeId }, include: { user: { select: { email: true, emailVerifiedAt: true } } } })) ?? fail("Complete your trade profile first");
    if (!t.user.emailVerifiedAt) fail("Confirm your email address before unlocking leads. Check your inbox for our link");
    if (!isOpen(job)) fail("This job is no longer available");
    const owner = await tx.user.findUnique({ where: { id: job.homeownerId }, select: { emailVerifiedAt: true, status: true } });
    if (!owner?.emailVerifiedAt || owner.status !== "active") fail("This job is no longer available"); // unconfirmed or suspended homeowner
    if (!t.trades.includes(job.category)) fail("This job isn't in one of your trades");
    if (job.skillOnlyUntil && job.skillOnlyUntil.getTime() > Date.now() && !(job.skill && t.skills.includes(job.skill)))
      fail("This job is with specialists in its type of work for now. It opens to every trade soon");
    const existing = await tx.unlock.findUnique({ where: { jobId_tradeId: { jobId, tradeId } } });
    if (existing?.status === "paid") fail("You've already unlocked this job");
    if (existing?.status === "refunded") fail("Your unlock for this job was refunded, so it can't be bought again");
    const taken = await tx.unlock.count({ where: { ...consumedUnlocksWhere(jobId), tradeId: { not: tradeId } } });
    if (taken >= MAX_UNLOCKS_PER_JOB) fail(`This job has already been unlocked by ${MAX_UNLOCKS_PER_JOB} trades`);
    const data = { status: "pending" as const, amountPence: UNLOCK_PRICE_PENCE, provider: paymentsLive() ? "stripe" : "demo", checkoutId: null, createdAt: new Date() };
    const unlock = existing ? await tx.unlock.update({ where: { id: existing.id }, data }) : await tx.unlock.create({ data: { ...data, jobId, tradeId } });
    return { unlock, job, email: t.user.email, previousCheckout: existing?.checkoutId };
  }, true);

  if (previousCheckout) void expireCheckout(previousCheckout); // a retry supersedes the abandoned session
  if (!paymentsLive()) {
    await confirmUnlock(unlock.id, `demo_${unlock.id}`);
    return { redirect: `/pro/leads/${jobId}?ok=${encodeURIComponent(`Unlocked (demo payment of ${unlockPriceLabel} — no card charged). Contact details are below.`)}` };
  }
  try {
    const { checkoutId, url } = await createUnlockCheckout({ unlockId: unlock.id, jobId, jobTitle: job.title, tradeEmail: email, amountPence: unlock.amountPence, origin });
    await prisma.unlock.update({ where: { id: unlock.id }, data: { checkoutId } });
    return { redirect: url };
  } catch (e) {
    await prisma.unlock.update({ where: { id: unlock.id }, data: { status: "failed" } });
    console.error("Stripe checkout failed", e);
    fail("We couldn't start the payment. Please try again.");
  }
  throw new Error("unreachable");
}

/** Mark an unlock paid (idempotent — called from the success redirect and the webhook). */
export async function confirmUnlock(unlockId: string, paymentRef: string) {
  await inTx(async (tx) => {
    const u = await tx.unlock.findUnique({ where: { id: unlockId }, include: { job: true, trade: true } });
    if (!u) fail("Unlock not found");
    if (u!.status === "paid" || u!.status === "refunded") return;
    await tx.unlock.update({ where: { id: u!.id }, data: { status: "paid", paymentRef, paidAt: new Date() } });
    if (u!.job.status === "open") await tx.job.update({ where: { id: u!.jobId }, data: { status: "shortlisting" } });
    await ensureThread(tx, u!.job, u!.tradeId);
    await notify(tx, u!.job.homeownerId, `${u!.trade.businessName} unlocked “${u!.job.title}” and will send you a quote`, `/account/jobs/${u!.jobId}`);
  });
}

/** Success-redirect path: verify the Checkout Session with Stripe before trusting it. */
export async function confirmCheckout(tradeId: string, checkoutId: string) {
  const u = await prisma.unlock.findUnique({ where: { checkoutId } });
  if (!u || u.tradeId !== tradeId) return false;
  if (u.status === "paid") return true;
  const paid = await paidCheckout(checkoutId);
  if (!paid || paid.unlockId !== u.id) return false;
  await confirmUnlock(u.id, paid.paymentRef);
  return true;
}

/** Abandoned / expired checkout releases the slot. */
export async function failCheckout(checkoutId: string) {
  await prisma.unlock.updateMany({ where: { checkoutId, status: "pending" }, data: { status: "failed" } });
}

const uniqueViolation = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";

// ---------- accounts ----------
const validPhone = (raw: string) => normalisePhone(raw) ?? fail("Please enter a valid UK mobile or phone number, e.g. 07700 900123");
export interface RegisterInput { role: Role; name: string; email: string; password: string; postcode: string; phone?: string; whatsappOptIn?: boolean; businessName?: string; trades?: string[] }

export async function registerUser(input: RegisterInput, db: Tx = prisma): Promise<User> {
  if (input.role !== "homeowner" && input.role !== "trade") fail("Invalid role");
  const name = text(input.name, LIMITS.name, "Your name");
  if (!name) fail("Please enter your name");
  const email = validEmail(input.email);
  checkPassword(input.password, { email, name });
  const businessName = text(input.businessName ?? "", LIMITS.businessName, "Business name");
  if (!isKnownPostcode(input.postcode.slice(0, LIMITS.postcode))) fail("Please enter a valid UK postcode");
  const trades = (input.trades ?? []).filter((t) => CATEGORIES.some((c) => c.slug === t));
  const phone = input.phone?.trim() ? validPhone(input.phone) : null;
  if (input.role === "trade" && !trades.length) fail("Choose at least one trade");
  const postcode = normalisePostcode(input.postcode);
  try {
    return await db.user.create({
      data: {
        role: input.role, name, email, passwordHash: await hashPassword(input.password), phone, whatsappOptIn: input.whatsappOptIn ?? true, postcode,
        trade: input.role === "trade" ? {
          create: {
            businessName: businessName || name, trades, postcode,
            verifications: { create: [{ kind: "id", label: "Photo ID" }, { kind: "insurance", label: "Public liability insurance" }] },
          },
        } : undefined,
      },
    });
  } catch (e) {
    if (uniqueViolation(e)) fail("An account with this email already exists");
    throw e;
  }
}

// ---------- homeowner ----------
export type JobInput = Pick<Job, "title" | "category" | "description" | "postcode" | "budget" | "timing" | "propertyType"> & { skill?: string | null; photos?: ProcessedPhoto[] };

export async function createJob(homeownerId: string, input: JobInput, db: Tx = prisma): Promise<Job> {
  if (!CATEGORIES.some((c) => c.slug === input.category)) fail("Choose a category");
  const title = text(input.title, LIMITS.title, "The job title");
  const description = text(input.description, LIMITS.description, "The description");
  if (title.length < 5) fail("Give your job a short title (5+ characters)");
  if (description.length < 30) fail("Describe the job in a bit more detail (30+ characters) so trades can quote accurately");
  if (!isKnownPostcode(input.postcode.slice(0, LIMITS.postcode))) fail("Please enter a valid UK postcode");
  if (!BUDGETS.some((b) => b.key === input.budget) || !TIMINGS.some((t) => t.key === input.timing) || !PROPERTY_TYPES.some((p) => p.key === input.propertyType)) fail("Please choose a budget, timing and property type");
  const skill = input.skill?.trim() || null;
  if (skill && !isSkillOf(skill, input.category)) fail("Choose a type of job that matches the trade");
  if ((input.photos?.length ?? 0) > MAX_JOB_PHOTOS) fail(`You can add up to ${MAX_JOB_PHOTOS} photos to a job`);
  const j = await db.job.create({ data: { category: input.category, skill, budget: input.budget, timing: input.timing, propertyType: input.propertyType, title, description, postcode: normalisePostcode(input.postcode), homeownerId } });
  if (input.photos?.length) await db.jobPhoto.createMany({ data: input.photos.map((p, position) => photoRow(j.id, position, p)) });
  // Trades only hear about jobs from confirmed email addresses; otherwise this happens when the email is confirmed.
  const owner = await db.user.findUnique({ where: { id: homeownerId }, select: { emailVerifiedAt: true } });
  if (owner?.emailVerifiedAt) await notifyMatchingTrades(db, j);
  return j;
}

type MatchJob = Pick<Job, "id" | "category" | "postcode" | "title"> & { skill?: string | null };

/** Active, confirmed trades in the job's trade whose service radius covers it, with distance and whether they have its skill. */
async function tradesInRange(db: Tx, j: MatchJob) {
  const candidates = await db.tradeProfile.findMany({ where: { trades: { has: j.category }, user: { status: "active", emailVerifiedAt: { not: null } } }, select: { userId: true, postcode: true, radiusMiles: true, skills: true } });
  return candidates.flatMap((t) => {
    const miles = distanceMiles(t.postcode, j.postcode);
    return miles !== null && miles <= t.radiusMiles ? [{ userId: t.userId, miles, skilled: !!j.skill && t.skills.includes(j.skill) }] : [];
  });
}

const leadText = (j: MatchJob, miles: number, skilled: boolean) =>
  skilled && j.skill ? `New ${skillLabel(j.skill).toLowerCase()} lead ${miles} miles away (matches your skills): “${j.title}”` : `New ${categoryName(j.category)} lead ${miles} miles away: “${j.title}”`;

/**
 * Tell matching trades about a job that has just gone live (posted by a confirmed homeowner, or released when they confirm).
 * Skill-first: if the job names a skill and at least SKILL_FIRST_MIN trades in range have it, only they are told, and the job
 * is kept to them for SKILL_FIRST_HOURS (releaseSkillLeads tells the rest afterwards). Otherwise the whole trade is told now.
 */
export async function notifyMatchingTrades(db: Tx, j: MatchJob) {
  const inRange = await tradesInRange(db, j);
  const skilled = inRange.filter((t) => t.skilled);
  const skillFirst = !!j.skill && skilled.length >= SKILL_FIRST_MIN;
  const told = skillFirst ? skilled : inRange;
  await db.job.update({ where: { id: j.id }, data: skillFirst ? { skillOnlyUntil: new Date(Date.now() + SKILL_FIRST_HOURS * 3600_000), widenNotifiedAt: null } : { skillOnlyUntil: null } });
  if (told.length) await db.notification.createMany({ data: told.map((t) => ({ userId: t.userId, text: leadText(j, t.miles, t.skilled), href: `/pro/leads/${j.id}` })) });
  return { notified: told.length, skillFirst };
}

/** Periodic job: open jobs whose skill-first window has ended go to the rest of the trade. Safe to run as often as you like. */
export async function releaseSkillLeads(now = new Date()) {
  const due = await prisma.job.findMany({ where: { skillOnlyUntil: { lte: now }, widenNotifiedAt: null, status: { in: ["open", "shortlisting"] } }, select: { id: true, category: true, postcode: true, title: true, skill: true } });
  let notified = 0;
  for (const j of due) {
    await inTx(async (tx) => {
      const claimed = await tx.job.updateMany({ where: { id: j.id, widenNotifiedAt: null }, data: { widenNotifiedAt: now } });
      if (claimed.count !== 1) return; // another run got it
      const rest = (await tradesInRange(tx, j)).filter((t) => !t.skilled);
      if (rest.length) await tx.notification.createMany({ data: rest.map((t) => ({ userId: t.userId, text: leadText(j, t.miles, false), href: `/pro/leads/${j.id}` })) });
      notified += rest.length;
    });
  }
  return { jobs: due.length, notified };
}

const photoRow = (jobId: string, position: number, p: ProcessedPhoto) =>
  ({ jobId, position, width: p.width, height: p.height, original: new Uint8Array(p.original), blurred: new Uint8Array(p.blurred), redactions: p.redactions });

/** Add already-checked photos to one of your open jobs. */
export async function addJobPhotos(homeownerId: string, jobId: string, photos: ProcessedPhoto[]) {
  if (!photos.length) fail("Choose at least one photo");
  return inTx(async (tx) => {
    const j = await getJob(tx, jobId);
    if (j.homeownerId !== homeownerId) fail("Job not found");
    if (!isOpen(j)) fail("Photos can only be added while the job is open");
    const existing = await tx.jobPhoto.findMany({ where: { jobId }, select: { position: true } });
    if (existing.length + photos.length > MAX_JOB_PHOTOS) fail(`You can add up to ${MAX_JOB_PHOTOS} photos to a job (this one has ${existing.length})`);
    const next = existing.reduce((m, p) => Math.max(m, p.position + 1), 0);
    await tx.jobPhoto.createMany({ data: photos.map((p, i) => photoRow(jobId, next + i, p)) });
    await audit(tx, homeownerId, "job.photos_added", jobId, `${photos.length} photo(s)`);
    return photos.length;
  });
}

/** Remove a photo from one of your jobs (any status: it's your data). */
export async function removeJobPhoto(homeownerId: string, photoId: string) {
  const p = (await prisma.jobPhoto.findUnique({ where: { id: photoId }, select: { jobId: true, job: { select: { homeownerId: true } } } })) ?? fail("Photo not found");
  if (p.job.homeownerId !== homeownerId) fail("Photo not found");
  await prisma.jobPhoto.delete({ where: { id: photoId } });
  await audit(prisma, homeownerId, "job.photo_removed", p.jobId);
  return p.jobId;
}

/** Sign-up and job post in one transaction, so a failed job never leaves an orphan account. */
export async function registerAndPostJob(account: Omit<RegisterInput, "role" | "postcode">, job: JobInput) {
  if (!account.phone?.trim()) fail("Please add a mobile or phone number so your trades can reach you");
  return inTx(async (tx) => {
    const user = await registerUser({ ...account, role: "homeowner", postcode: job.postcode }, tx);
    return { user, job: await createJob(user.id, job, tx) };
  });
}

/** Signed-in homeowner posts a job; the contact number is required and saved to their account. */
export async function postJobAs(homeownerId: string, job: JobInput, phoneRaw: string, whatsappOptIn = true) {
  if (!phoneRaw.trim()) fail("Please add a mobile or phone number so your trades can reach you");
  const phone = validPhone(phoneRaw);
  return inTx(async (tx) => {
    await tx.user.update({ where: { id: homeownerId }, data: { phone, whatsappOptIn } });
    return createJob(homeownerId, job, tx);
  });
}

// ---------- profile ----------
export interface AccountInput { name: string; email: string; phone?: string; whatsappOptIn?: boolean; postcode?: string; currentPassword?: string }

/** Any signed-in user updates their own details. Homeowners must keep a phone number and postcode. */
/** Saves the profile. A new email address is not applied here: it's returned as pendingEmail, and the caller sends a
 *  confirmation link to it (lib/email-verification.ts). The address changes only when that link is clicked. */
export async function updateAccount(userId: string, input: AccountInput): Promise<{ pendingEmail?: string }> {
  const u = (await prisma.user.findUnique({ where: { id: userId }, omit: { passwordHash: false } })) ?? fail("Account not found");
  const name = text(input.name, LIMITS.name, "Your name");
  if (!name) fail("Please enter your name");
  const email = validEmail(input.email);
  // Changing the sign-in email is an account-takeover path, so it needs the current password (OWASP ASVS 2.5 / 3.7).
  if (email !== u.email && !(input.currentPassword && (await verifyPassword(input.currentPassword, u.passwordHash)))) fail("Enter your current password to change your email address");
  const data: Prisma.UserUpdateInput = { name };
  const pendingEmail = email !== u.email ? email : undefined;
  if (pendingEmail && (await prisma.user.count({ where: { email: pendingEmail } }))) fail("That email is already used by another account");
  if (input.phone !== undefined) {
    if (!input.phone.trim() && u.role === "homeowner") fail("Please keep a phone number on your account so your trades can reach you");
    data.phone = input.phone.trim() ? validPhone(input.phone) : null;
  }
  if (input.whatsappOptIn !== undefined) data.whatsappOptIn = input.whatsappOptIn;
  if (input.postcode !== undefined) {
    if (!isKnownPostcode(input.postcode)) fail("Please enter a valid UK postcode");
    data.postcode = normalisePostcode(input.postcode);
  }
  try {
    await prisma.user.update({ where: { id: userId }, data });
  } catch (e) {
    if (uniqueViolation(e)) fail("That email is already used by another account");
    throw e;
  }
  await audit(prisma, userId, "account.updated", userId, Object.keys(data).join(", "));
  return { pendingEmail };
}

export async function changePassword(userId: string, current: string, next: string) {
  const u = (await prisma.user.findUnique({ where: { id: userId }, omit: { passwordHash: false } })) ?? fail("Account not found");
  if (!(await verifyPassword(current, u.passwordHash))) fail("Your current password is incorrect");
  checkPassword(next, { email: u.email, name: u.name });
  if (next === current) fail("Choose a password you haven't used here before");
  await prisma.user.update({ where: { id: userId }, data: { passwordHash: await hashPassword(next) } });
  await audit(prisma, userId, "account.password_changed", userId);
}

export async function declineQuote(homeownerId: string, quoteId: string) {
  await inTx(async (tx) => {
    const q = await getQuote(tx, quoteId);
    if (q.job.homeownerId !== homeownerId) fail("You don't own this job");
    if (q.status !== "submitted") fail("This quote can't be declined");
    await tx.quote.update({ where: { id: q.id }, data: { status: "declined" } });
    await tx.job.update({ where: { id: q.jobId }, data: { updatedAt: new Date() } });
    await notify(tx, q.tradeId, `Your quote for “${q.job.title}” wasn't selected this time.`, "/pro/jobs");
  });
}

export async function hireQuote(homeownerId: string, quoteId: string) {
  await inTx(async (tx) => {
    const q = await getQuote(tx, quoteId);
    if (q.job.homeownerId !== homeownerId) fail("You don't own this job");
    if (q.status !== "submitted") fail("This quote can't be accepted");
    if (!isOpen(q.job)) fail("This job is no longer open");
    await tx.quote.update({ where: { id: q.id }, data: { status: "hired" } });
    await tx.job.update({ where: { id: q.jobId }, data: { status: "hired", hiredTradeId: q.tradeId } });
    const others = await tx.quote.findMany({ where: { jobId: q.jobId, id: { not: q.id }, status: "submitted" } });
    await tx.quote.updateMany({ where: { id: { in: others.map((o) => o.id) } }, data: { status: "declined" } });
    for (const o of others) await notify(tx, o.tradeId, `“${q.job.title}” has been awarded to another trade.`, "/pro/jobs");
    await notify(tx, q.tradeId, `🎉 You've been hired for “${q.job.title}”!`, "/pro/jobs");
  }, true);
}

export async function completeJob(homeownerId: string, jobId: string) {
  await inTx(async (tx) => {
    const j = await ownJob(tx, homeownerId, jobId);
    if (j.status !== "hired") fail("Only hired jobs can be marked complete");
    await tx.job.update({ where: { id: j.id }, data: { status: "completed", completedAt: new Date() } });
    if (j.hiredTradeId) await notify(tx, j.hiredTradeId, j.tradeCompletedAt ? `The homeowner confirmed “${j.title}” is complete.` : `“${j.title}” was marked complete. A review is on its way.`, "/pro/jobs");
  });
}

/** The hired trade says the work is finished. The job stays "hired" until the homeowner confirms or disputes
 *  (or COMPLETION_CONFIRM_DAYS pass, see autoConfirmCompletions). */
export async function tradeCompleteJob(tradeId: string, jobId: string) {
  await inTx(async (tx) => {
    const j = await getJob(tx, jobId);
    if (j.hiredTradeId !== tradeId) fail("Only the hired trade can mark this job complete");
    if (j.status !== "hired") fail("Only hired jobs can be marked complete");
    if (j.tradeCompletedAt) fail("You've already marked this job complete. Waiting for the homeowner to confirm.");
    if (await tx.dispute.count({ where: { jobId, status: "open" } })) fail("This job has an open dispute. Our team will be in touch to resolve it first.");
    await tx.job.update({ where: { id: j.id }, data: { tradeCompletedAt: new Date() } });
    await notify(tx, j.homeownerId, `Your tradesperson says “${j.title}” is finished. Please confirm, or tell us if something isn't right, within ${COMPLETION_CONFIRM_DAYS} days.`, `/account/jobs/${j.id}`);
    await audit(tx, tradeId, "job.completion_claimed", j.id);
  });
}

/** Homeowner disputes a trade-marked completion: the claim is withdrawn and a dispute is opened for admins. */
export async function disputeCompletion(homeownerId: string, jobId: string, reason: string) {
  reason = text(reason, LIMITS.reason, "Your explanation");
  if (reason.length < 20) fail("Please explain what isn't finished (20+ characters)");
  await inTx(async (tx) => {
    const j = await ownJob(tx, homeownerId, jobId);
    if (j.status !== "hired" || !j.tradeCompletedAt) fail("There's no completion to dispute on this job");
    if (await tx.dispute.count({ where: { jobId, status: "open" } })) fail("There's already an open dispute on this job");
    await tx.job.update({ where: { id: j.id }, data: { tradeCompletedAt: null } });
    await tx.dispute.create({ data: { jobId, raisedById: homeownerId, reason: `Completion disputed: ${reason.trim()}` } });
    if (j.hiredTradeId) await notify(tx, j.hiredTradeId, `The homeowner says “${j.title}” isn't finished yet. Our team will help you both resolve it.`, "/pro/jobs");
    await notifyAdmins(tx, `Completion disputed on “${j.title}”`, "/admin/disputes");
  }, true);
}

/** Confirm trade-marked completions the homeowner left unanswered. Run daily (cron) or from the admin dashboard. */
export async function autoConfirmCompletions() {
  const cutoff = new Date(Date.now() - COMPLETION_CONFIRM_DAYS * 864e5);
  const due = await prisma.job.findMany({ where: { status: "hired", tradeCompletedAt: { lt: cutoff }, disputes: { none: { status: "open" } } }, select: { id: true } });
  let n = 0;
  for (const { id } of due) {
    const done = await inTx(async (tx) => {
      const j = await getJob(tx, id);
      if (j.status !== "hired" || !j.tradeCompletedAt || j.tradeCompletedAt >= cutoff) return false;
      if (await tx.dispute.count({ where: { jobId: id, status: "open" } })) return false;
      await tx.job.update({ where: { id }, data: { status: "completed", completedAt: new Date() } });
      await notify(tx, j.homeownerId, `“${j.title}” was confirmed complete automatically after ${COMPLETION_CONFIRM_DAYS} days. You can still leave a review.`, `/account/jobs/${id}`);
      if (j.hiredTradeId) await notify(tx, j.hiredTradeId, `“${j.title}” is now confirmed complete.`, "/pro/jobs");
      return true;
    }, true);
    if (done) n++;
  }
  return n;
}

export async function cancelJob(homeownerId: string, jobId: string) {
  const refunds = await inTx(async (tx) => {
    const j = await ownJob(tx, homeownerId, jobId);
    if (!isOpen(j)) fail("Only jobs that haven't been awarded can be cancelled. Raise a dispute instead.");
    await tx.job.update({ where: { id: j.id }, data: { status: "cancelled" } });
    return closeJob(tx, j, "homeowner cancelled the job");
  });
  await executeRefunds(refunds);
}

/** Decline open quotes, release pending checkouts and refund every paid unlock. */
async function closeJob(tx: Tx, j: Job, reason: string) {
  await tx.quote.updateMany({ where: { jobId: j.id, status: "submitted" }, data: { status: "declined" } });
  const pending = await tx.unlock.findMany({ where: { jobId: j.id, status: "pending" } });
  await tx.unlock.updateMany({ where: { jobId: j.id, status: "pending" }, data: { status: "failed" } });
  for (const p of pending) if (p.checkoutId) void expireCheckout(p.checkoutId);
  return claimRefunds(tx, { jobId: j.id }, reason);
}

export async function leaveReview(homeownerId: string, jobId: string, r: { quality: number; reliability: number; value: number; tidiness: number; comment: string }) {
  for (const k of ["quality", "reliability", "value", "tidiness"] as const) if (!(Number.isInteger(r[k]) && r[k] >= 1 && r[k] <= 5)) fail("Please rate every category from 1 to 5");
  r = { ...r, comment: text(r.comment, LIMITS.reviewComment, "Your comment") };
  if (r.comment.length < 10) fail("Please write a short comment (10+ characters)");
  try {
    await inTx(async (tx) => {
      const j = await ownJob(tx, homeownerId, jobId);
      if (j.status !== "completed" || !j.hiredTradeId) fail("You can review once the job is completed");
      await tx.review.create({ data: { jobId: j.id, tradeId: j.hiredTradeId!, homeownerId, ...r, comment: r.comment.trim() } });
      await notify(tx, j.hiredTradeId!, `New review for “${j.title}”`, "/pro/reviews");
    });
  } catch (e) {
    if (uniqueViolation(e)) fail("You've already reviewed this job");
    throw e;
  }
}

export async function raiseDispute(userId: string, jobId: string, reason: string) {
  reason = text(reason, LIMITS.reason, "Your explanation");
  if (reason.length < 20) fail("Please explain the problem (20+ characters)");
  await inTx(async (tx) => {
    const j = await getJob(tx, jobId);
    const engagedTrade = await tx.unlock.count({ where: { jobId, tradeId: userId, status: { in: ["paid", "refunded"] } } });
    if (j.homeownerId !== userId && j.hiredTradeId !== userId && !engagedTrade) fail("You're not part of this job");
    if (await tx.dispute.count({ where: { jobId, status: "open" } })) fail("There's already an open dispute on this job");
    await tx.dispute.create({ data: { jobId, raisedById: userId, reason: reason.trim() } });
    await notifyAdmins(tx, `New dispute on “${j.title}”`, "/admin/disputes");
  }, true);
}

// ---------- tradesperson ----------
export async function submitQuote(tradeId: string, jobId: string, input: { message: string; priceLow: number; priceHigh: number; durationDays: number; earliestStart: string }) {
  if (!(input.priceLow > 0) || !(input.priceHigh >= input.priceLow)) fail("Enter a valid price range (low ≤ high)");
  bounded(input.priceHigh, 1, LIMITS.price, `Prices can be at most £${LIMITS.price.toLocaleString("en-GB")}`);
  bounded(input.durationDays, 1, LIMITS.durationDays, `Enter an estimated duration between 1 and ${LIMITS.durationDays} days`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.earliestStart) || Number.isNaN(dateOnly(input.earliestStart).getTime())) fail("Enter your earliest start date");
  input = { ...input, message: text(input.message, LIMITS.quoteMessage, "Your message") };
  if (input.message.length < 20) fail("Add a short message explaining your quote (20+ characters)");
  return inTx(async (tx) => {
    const j = await getJob(tx, jobId);
    const t = (await tx.tradeProfile.findUnique({ where: { userId: tradeId } })) ?? fail("Complete your trade profile first");
    if (!isOpen(j)) fail("This job is no longer accepting quotes");
    if (!(await hasPaidUnlock(tx, jobId, tradeId))) fail(`Unlock this job (${unlockPriceLabel}) before sending a quote`);
    if (await tx.quote.count({ where: { jobId, tradeId, status: { not: "withdrawn" } } })) fail("You've already quoted for this job");
    const scan = scanMessage(input.message.trim(), true);
    const q = await tx.quote.create({
      data: { jobId, tradeId, message: scan.body, priceLow: Math.round(input.priceLow), priceHigh: Math.round(input.priceHigh), durationDays: Math.round(input.durationDays), earliestStart: dateOnly(input.earliestStart) },
    });
    const thread = await ensureThread(tx, j, tradeId);
    await tx.message.create({ data: { threadId: thread.id, senderId: tradeId, body: scan.body, originalBody: scan.flagged ? input.message.trim() : null, flagged: scan.flagged, flagReason: scan.reason } });
    await notify(tx, j.homeownerId, `${t.businessName} sent a quote for “${j.title}”`, `/account/jobs/${j.id}`);
    return q;
  }, true);
}

export async function withdrawQuote(tradeId: string, quoteId: string) {
  const { count } = await prisma.quote.updateMany({ where: { id: quoteId, tradeId, status: "submitted" }, data: { status: "withdrawn" } });
  if (!count) fail("Only your own pending quotes can be withdrawn");
}

export async function replyToReview(tradeId: string, reviewId: string, reply: string) {
  reply = text(reply, LIMITS.reviewReply, "Your reply");
  if (reply.length < 5) fail("Reply is too short");
  const { count } = await prisma.review.updateMany({ where: { id: reviewId, tradeId, reply: null }, data: { reply: reply.trim() } });
  if (!count) fail("You can reply once to reviews of your own work");
}

export async function updateTradeProfile(tradeId: string, input: { businessName: string; bio: string; trades: string[]; skills?: string[]; radiusMiles: number; yearsExperience: number; dayRate?: number; postcode: string; phone?: string; whatsappOptIn?: boolean }) {
  const trades = [...new Set(input.trades.filter((s) => CATEGORIES.some((c) => c.slug === s)))];
  if (!trades.length) fail("Choose at least one trade");
  // Skills only count within the trades chosen; unticking a trade drops its skills.
  const skills = input.skills === undefined ? undefined : [...new Set(input.skills.filter((k) => trades.some((t) => isSkillOf(k, t))))];
  if (!isKnownPostcode(input.postcode.slice(0, LIMITS.postcode))) fail("Please enter a valid UK postcode");
  const postcode = normalisePostcode(input.postcode);
  input = { ...input, businessName: text(input.businessName, LIMITS.businessName, "Business name"), bio: text(input.bio, LIMITS.bio, "About your business") };
  if (input.dayRate !== undefined) bounded(input.dayRate, 0, LIMITS.dayRate, `Day rate can be at most £${LIMITS.dayRate.toLocaleString("en-GB")}`);
  bounded(input.yearsExperience || 0, 0, LIMITS.years, "Enter your years of experience");
  await inTx(async (tx) => {
    const t = (await tx.tradeProfile.findUnique({ where: { userId: tradeId } })) ?? fail("Profile not found");
    await tx.tradeProfile.update({
      where: { userId: tradeId },
      data: {
        businessName: input.businessName.trim() || t.businessName, bio: input.bio.trim(), trades, postcode,
        skills: skills ?? t.skills.filter((k) => trades.some((tr) => isSkillOf(k, tr))),
        radiusMiles: Math.min(100, Math.max(1, Math.round(input.radiusMiles) || 15)), yearsExperience: Math.max(0, Math.round(input.yearsExperience) || 0),
        dayRate: input.dayRate ? Math.round(input.dayRate) : null,
      },
    });
    await tx.user.update({ where: { id: tradeId }, data: { postcode, ...(input.whatsappOptIn !== undefined ? { whatsappOptIn: input.whatsappOptIn } : {}), ...(input.phone !== undefined ? { phone: input.phone.trim() ? validPhone(input.phone) : null } : {}) } });
  });
}

const FIXED_LABELS: Partial<Record<VerificationKind, string>> = { id: "Photo ID", insurance: "Public liability insurance" };

/**
 * A trade submits (or resubmits) a verification item for review. Photo ID and insurance need at least one image of the
 * document; ID also needs its type. For ID we don't store the document number: the image is enough for the check.
 * `documents` are already checked and encrypted (lib/verification-docs.ts); they replace any earlier images.
 */
export async function submitVerification(tradeId: string, input: { kind: VerificationKind; label?: string; reference?: string; expiresAt?: string; itemId?: string; docType?: string; documents?: StoredDocument[] }) {
  if (!["id", "insurance", "qualification"].includes(input.kind)) fail("Unknown verification type");
  const documents = input.documents ?? [];
  // Insurance may arrive as a PDF rendered to up to MAX_PDF_PAGES images; everything else is at most MAX_DOCUMENT_IMAGES photos.
  if (documents.length > (input.kind === "insurance" ? MAX_PDF_PAGES : MAX_DOCUMENT_IMAGES)) fail(`Upload up to ${MAX_DOCUMENT_IMAGES} images per document`);
  const label = FIXED_LABELS[input.kind] ?? text(input.label ?? "", LIMITS.label, "The name");
  if (!label) fail("Enter what you're verifying");
  const reference = input.kind === "id" ? "" : text(input.reference ?? "", LIMITS.reference, "The reference");
  if (input.kind === "id" && !ID_TYPES.some((t) => t.key === input.docType)) fail("Choose the type of photo ID");
  if (input.kind !== "qualification" && !documents.length) fail(input.kind === "id" ? "Upload a photo of your ID" : "Upload a photo of your insurance certificate or policy schedule");
  if (input.expiresAt && (!/^\d{4}-\d{2}-\d{2}$/.test(input.expiresAt) || Number.isNaN(dateOnly(input.expiresAt).getTime()))) fail("Enter a valid expiry date");
  if (input.kind === "insurance" && !input.expiresAt) fail("Insurance needs an expiry date");
  const expiresAt = input.expiresAt ? dateOnly(input.expiresAt) : null;
  if (expiresAt && expiresAt < todayUtc()) fail("That document has already expired");
  await inTx(async (tx) => {
    const t = (await tx.tradeProfile.findUnique({ where: { userId: tradeId } })) ?? fail("Profile not found");
    const data = {
      label, reference: reference.trim() || null, expiresAt, status: "pending" as const, note: null, submittedAt: new Date(), reviewedAt: null,
      docType: input.kind === "id" ? input.docType! : null,
    };
    let id: string;
    if (input.itemId) {
      const v = (await tx.verification.findFirst({ where: { id: input.itemId, tradeId, kind: input.kind } })) ?? fail("Verification item not found");
      await tx.verification.update({ where: { id: v.id }, data });
      id = v.id;
    } else {
      id = (await tx.verification.create({ data: { ...data, tradeId, kind: input.kind } })).id;
    }
    if (documents.length) {
      await tx.verificationDocument.deleteMany({ where: { verificationId: id } });
      await tx.verificationDocument.createMany({ data: documents.map((d, position) => ({ verificationId: id, position, width: d.width, height: d.height, data: new Uint8Array(d.data) })) });
    }
    await notifyAdmins(tx, `${t.businessName} submitted ${label} for verification`, "/admin/verifications");
  });
}

// ---------- messaging ----------
export async function sendMessage(userId: string, threadId: string, raw: string) {
  const body = text(raw, LIMITS.message, "Your message");
  if (!body) fail("Message is empty");
  return inTx(async (tx) => {
    const t = (await tx.thread.findUnique({ where: { id: threadId }, include: { job: true } })) ?? fail("Conversation not found");
    if (t.homeownerId !== userId && t.tradeId !== userId) fail("You're not part of this conversation");
    if (t.job.status === "removed") fail("This job was removed by TrademanConnect");
    const unlocked = await hasPaidUnlock(tx, t.jobId, t.tradeId);
    if (!unlocked && !(await tx.quote.count({ where: { jobId: t.jobId, tradeId: t.tradeId, status: "hired" } }))) fail("This conversation is closed because the unlock was refunded");
    const scan = scanMessage(body, true);
    await tx.message.create({ data: { threadId, senderId: userId, body: scan.body, originalBody: scan.flagged && scan.body !== body ? body : null, flagged: scan.flagged, flagReason: scan.reason } });
    const recipient = userId === t.homeownerId ? t.tradeId : t.homeownerId;
    await notify(tx, recipient, `New message about “${t.job.title}”`, `/messages/${t.id}`);
    return { ...scan, redacted: scan.body !== body };
  });
}

/** Fair-lead guarantee: refund the unlock fee if the homeowner neither replies nor decides within N days. Run from cron in production. */
export async function refundStaleUnlocks() {
  const cutoff = new Date(Date.now() - STALE_UNLOCK_DAYS * 864e5);
  const stale = await prisma.unlock.findMany({
    where: { status: "paid", paidAt: { lt: cutoff }, job: { status: { in: ["open", "shortlisting"] } } },
    include: { job: { select: { homeownerId: true } } },
  });
  let n = 0;
  for (const u of stale) {
    const [replied, decided] = await Promise.all([
      prisma.message.count({ where: { thread: { jobId: u.jobId, tradeId: u.tradeId }, senderId: u.job.homeownerId, createdAt: { gt: u.paidAt! } } }),
      prisma.quote.count({ where: { jobId: u.jobId, tradeId: u.tradeId, status: { in: ["hired", "declined"] } } }),
    ]);
    if (replied || decided) continue;
    const claimed = await inTx((tx) => claimRefunds(tx, { id: u.id }, `homeowner didn't respond within ${STALE_UNLOCK_DAYS} days`));
    await executeRefunds(claimed);
    n += claimed.length;
  }
  return n;
}

// ---------- admin ----------
export async function adminRemoveJob(adminId: string, jobId: string, reason: string) {
  reason = text(reason, LIMITS.reason, "The reason");
  if (!reason) fail("Give a reason for removal");
  const refunds = await inTx(async (tx) => {
    const j = await getJob(tx, jobId);
    await tx.job.update({ where: { id: jobId }, data: { status: "removed", removedReason: reason.trim() } });
    const claimed = await closeJob(tx, j, "job removed by TrademanConnect");
    await notify(tx, j.homeownerId, `Your job “${j.title}” was removed: ${reason.trim()}`, "/account");
    await audit(tx, adminId, "job.removed", jobId, reason.trim());
    return claimed;
  });
  await executeRefunds(refunds);
}

export async function adminRestoreJob(adminId: string, jobId: string) {
  await inTx(async (tx) => {
    const { count } = await tx.job.updateMany({ where: { id: jobId, status: "removed" }, data: { status: "open", removedReason: null } });
    if (!count) fail("Job isn't removed");
    await audit(tx, adminId, "job.restored", jobId);
  });
}

export async function adminSetUserStatus(adminId: string, userId: string, status: UserStatus, reason: string) {
  if (!["active", "suspended"].includes(status)) fail("Invalid status");
  reason = text(reason, LIMITS.reason, "The reason");
  if (!reason) fail("Give a reason");
  return inTx(async (tx) => {
    const u = (await tx.user.findUnique({ where: { id: userId } })) ?? fail("User not found");
    if (u.role === "admin") fail("Admins can't be suspended here");
    if (u.status === "deleted") fail("This account has been deleted");
    if (u.status === status) fail(status === "suspended" ? "This account is already suspended" : "This account is already active");
    await tx.user.update({ where: { id: userId }, data: { status } });
    if (status === "suspended") await tx.session.deleteMany({ where: { userId } }); // sign them out everywhere now
    await audit(tx, adminId, status === "suspended" ? "user.suspended" : "user.reactivated", userId, reason.trim());
    // Who to tell (see sendAccountStatusNotice). The admin's reason is internal and isn't sent.
    return { email: u.email, name: u.name, role: u.role, status };
  });
}

export async function adminReviewVerification(adminId: string, tradeId: string, itemId: string, decision: "approved" | "rejected", note?: string) {
  if (!["approved", "rejected"].includes(decision)) fail("Invalid decision");
  note = text(note ?? "", LIMITS.note, "The note");
  if (decision === "rejected" && !note) fail("Explain why it was rejected so the trade can fix it");
  await inTx(async (tx) => {
    const v = (await tx.verification.findFirst({ where: { id: itemId, tradeId } })) ?? fail("Item not found");
    if (v.status !== "pending") fail("This item has already been reviewed");
    await tx.verification.update({ where: { id: v.id }, data: { status: decision, note: decision === "rejected" ? note!.trim() : null, reviewedAt: new Date() } });
    await notify(tx, tradeId, decision === "approved" ? `✅ ${v.label} verified` : `❌ ${v.label} rejected: ${note!.trim()}`, "/pro/profile");
    await audit(tx, adminId, `verification.${decision}`, tradeId, v.label + (note?.trim() ? ` — ${note.trim()}` : ""));
  });
}

export async function adminReviewMessage(adminId: string, messageId: string, action: "ok" | "hide") {
  if (action !== "ok" && action !== "hide") fail("Invalid action");
  await inTx(async (tx) => {
    const m = (await tx.message.findUnique({ where: { id: messageId } })) ?? fail("Message not found");
    await tx.message.update({
      where: { id: m.id },
      data: action === "hide" ? { reviewed: true, originalBody: m.originalBody ?? m.body, body: "[message removed by TrademanConnect]" } : { reviewed: true },
    });
    await audit(tx, adminId, action === "hide" ? "message.hidden" : "message.cleared", messageId);
  });
}

export async function adminResolveDispute(adminId: string, disputeId: string, resolution: string, refundUnlocks: boolean) {
  resolution = text(resolution, LIMITS.reason, "The resolution");
  if (!resolution) fail("Write a resolution note");
  const refunds = await inTx(async (tx) => {
    const d = (await tx.dispute.findUnique({ where: { id: disputeId }, include: { job: true } })) ?? fail("Dispute not found");
    if (d.status !== "open") fail("Dispute is already resolved");
    await tx.dispute.update({ where: { id: d.id }, data: { status: "resolved", resolution: resolution.trim(), resolvedAt: new Date() } });
    const claimed = refundUnlocks ? await claimRefunds(tx, { jobId: d.jobId }, "dispute resolved by TrademanConnect") : [];
    const j = d.job;
    const parties = new Set([j.homeownerId, j.hiredTradeId, d.raisedById].filter(Boolean) as string[]);
    for (const p of parties) await notify(tx, p, `Dispute on “${j.title}” resolved: ${resolution.trim()}`, p === j.homeownerId ? `/account/jobs/${j.id}` : "/pro/jobs");
    await audit(tx, adminId, "dispute.resolved", disputeId, resolution.trim());
    return claimed;
  });
  await executeRefunds(refunds);
}

export async function adminHideReview(adminId: string, reviewId: string, hidden: boolean) {
  await inTx(async (tx) => {
    const { count } = await tx.review.updateMany({ where: { id: reviewId }, data: { hidden } });
    if (!count) fail("Review not found");
    await audit(tx, adminId, hidden ? "review.hidden" : "review.restored", reviewId);
  });
}

/** Refund one unlock, or retry a refund the provider previously rejected. */
export async function adminRefundUnlock(adminId: string, unlockId: string, reason: string) {
  reason = text(reason, LIMITS.reason, "The reason");
  if (!reason) fail("Give a reason");
  const u = (await prisma.unlock.findUnique({ where: { id: unlockId } })) ?? fail("Unlock not found");
  if (u.status === "refunded" && u.refundError) {
    await executeRefunds([u]);
    await audit(prisma, adminId, "unlock.refund_retried", unlockId, reason.trim());
    return;
  }
  if (u.status !== "paid") fail("Only paid unlocks can be refunded");
  const claimed = await inTx(async (tx) => {
    const c = await claimRefunds(tx, { id: unlockId }, reason.trim());
    await audit(tx, adminId, "unlock.refunded", unlockId, reason.trim());
    return c;
  });
  await executeRefunds(claimed);
}

// ---------- authentication ----------
/**
 * Check an email + password. Unknown emails still run a full scrypt verification against a dummy hash, so response
 * time doesn't reveal which emails are registered. Old-format hashes are upgraded after a successful check.
 */
export async function authenticate(emailRaw: string, password: string): Promise<{ user: User } | { error: "invalid" | "inactive"; userId?: string }> {
  const email = clean(emailRaw).toLowerCase().slice(0, LIMITS.email);
  const u = email ? await prisma.user.findUnique({ where: { email }, omit: { passwordHash: false } }) : null;
  const ok = await verifyPassword(password.slice(0, 1024), u?.passwordHash ?? (await dummyHash()));
  if (!u || !ok) return { error: "invalid", userId: u?.id };
  if (u.status !== "active") return { error: "inactive", userId: u.id };
  if (needsRehash(u.passwordHash)) await prisma.user.update({ where: { id: u.id }, data: { passwordHash: await hashPassword(password) } });
  const { passwordHash: _omit, ...user } = u;
  return { user };
}

/** Re-check the signed-in user's password before a sensitive action (delete account, change email). */
export async function confirmPassword(userId: string, password: string) {
  const u = (await prisma.user.findUnique({ where: { id: userId }, omit: { passwordHash: false } })) ?? fail("Account not found");
  if (!(await verifyPassword(password.slice(0, 1024), u.passwordHash))) fail("Your password is incorrect");
}

// ---------- data protection (UK GDPR) ----------
/**
 * Right of access and data portability (UK GDPR Art. 15 and 20): everything we hold about the user, as JSON.
 * Other people's personal data is limited to what the user already sees in the app (names on jobs and threads).
 */
export async function exportUserData(userId: string) {
  const user = (await prisma.user.findUnique({ where: { id: userId } })) ?? fail("Account not found");
  const threadWhere = { OR: [{ homeownerId: userId }, { tradeId: userId }] };
  const [trade, jobs, quotes, unlocks, threads, reviewsWritten, reviewsReceived, disputes, notifications, sessions, activity] = await Promise.all([
    prisma.tradeProfile.findUnique({ where: { userId }, include: { verifications: { select: { kind: true, label: true, docType: true, reference: true, status: true, expiresAt: true, submittedAt: true, reviewedAt: true, note: true, documents: { orderBy: { position: "asc" }, select: { createdAt: true, data: true } } } } } }),
    prisma.job.findMany({ where: { homeownerId: userId }, select: { id: true, title: true, category: true, skill: true, description: true, postcode: true, budget: true, timing: true, propertyType: true, status: true, createdAt: true, completedAt: true, photos: { orderBy: { position: "asc" }, select: { createdAt: true, redactions: true, original: true } } } }),
    prisma.quote.findMany({ where: { OR: [{ tradeId: userId }, { job: { homeownerId: userId } }] }, select: { id: true, jobId: true, tradeId: true, priceLow: true, priceHigh: true, durationDays: true, earliestStart: true, message: true, status: true, createdAt: true } }),
    prisma.unlock.findMany({ where: { tradeId: userId }, select: { id: true, jobId: true, status: true, amountPence: true, provider: true, paidAt: true, refundedAt: true, refundReason: true, createdAt: true } }),
    prisma.thread.findMany({
      where: threadWhere,
      select: {
        id: true, jobId: true, createdAt: true, job: { select: { title: true } }, homeowner: { select: { name: true } }, trade: { select: { businessName: true } },
        messages: { orderBy: { createdAt: "asc" }, select: { senderId: true, body: true, createdAt: true } },
      },
    }),
    prisma.review.findMany({ where: { homeownerId: userId }, select: { jobId: true, tradeId: true, quality: true, reliability: true, value: true, tidiness: true, comment: true, reply: true, createdAt: true } }),
    prisma.review.findMany({ where: { tradeId: userId }, select: { jobId: true, quality: true, reliability: true, value: true, tidiness: true, comment: true, reply: true, hidden: true, createdAt: true } }),
    prisma.dispute.findMany({ where: { raisedById: userId }, select: { jobId: true, reason: true, status: true, resolution: true, createdAt: true, resolvedAt: true } }),
    prisma.notification.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, select: { text: true, read: true, createdAt: true } }),
    prisma.session.findMany({ where: { userId }, select: { device: true, createdAt: true, lastSeenAt: true, expiresAt: true } }),
    prisma.auditEvent.findMany({ where: { OR: [{ actorId: userId }, { target: userId }] }, orderBy: { createdAt: "desc" }, select: { action: true, detail: true, createdAt: true } }),
  ]);
  await audit(prisma, userId, "data.exported", userId);
  return {
    exportedAt: new Date().toISOString(),
    controller: "TrademanConnect (trademanconnect.com) — support@trademanconnect.com",
    account: user,
    tradeProfile: trade && { ...trade, verifications: trade.verifications.map((v) => ({ ...v, documents: v.documents.map((d) => ({ uploadedAt: d.createdAt, jpegBase64: decryptBytes(Buffer.from(d.data), documentKey()).toString("base64") })) })) },
    jobs: jobs.map((j) => ({ ...j, photos: j.photos.map((p) => ({ uploadedAt: p.createdAt, blurredForTrades: p.redactions, jpegBase64: Buffer.from(p.original).toString("base64") })) })),
    quotes, unlockPayments: unlocks,
    conversations: threads.map((t) => ({ ...t, messages: t.messages.map((m) => ({ from: m.senderId === userId ? "you" : "other party", body: m.body, sentAt: m.createdAt })) })),
    reviewsWritten, reviewsReceived, disputesRaised: disputes, notifications, signedInDevices: sessions, accountActivity: activity,
  };
}

/**
 * Right to erasure (UK GDPR Art. 17). Personal data is removed or anonymised; records we must keep for legal and
 * accounting reasons (unlock payments: 6 years for HMRC; disputes and the audit trail: legal claims) stay, linked
 * only to an anonymous placeholder. Open jobs are cancelled and their trades refunded.
 */
export async function deleteAccount(userId: string, password: string) {
  await confirmPassword(userId, password);
  const refunds = await inTx(async (tx) => {
    const u = (await tx.user.findUnique({ where: { id: userId } })) ?? fail("Account not found");
    if (u.role === "admin") fail("Admin accounts are removed by another administrator");
    if (u.status === "deleted") fail("This account has already been deleted");
    const activeWork = await tx.job.count({ where: { status: "hired", OR: [{ homeownerId: userId }, { hiredTradeId: userId }] } });
    if (activeWork) fail("You have a job in progress. Finish it (or raise a dispute) before deleting your account, so nobody is left without a contact.");
    if (await tx.dispute.count({ where: { status: "open", job: { OR: [{ homeownerId: userId }, { hiredTradeId: userId }] } } })) fail("There's an open dispute on one of your jobs. We need to resolve it before your account can be deleted.");

    // Homeowner: cancel open jobs (refunding trades) and strip the free text, which can contain personal details.
    const open = await tx.job.findMany({ where: { homeownerId: userId, status: { in: ["open", "shortlisting"] } } });
    const claimed: Unlock[] = [];
    for (const j of open) {
      await tx.job.update({ where: { id: j.id }, data: { status: "cancelled" } });
      claimed.push(...(await closeJob(tx, j, "homeowner deleted their account")));
    }
    await tx.job.updateMany({ where: { homeownerId: userId }, data: { description: "[removed: account deleted]", postcode: "", removedReason: null } });
    await tx.jobPhoto.deleteMany({ where: { job: { homeownerId: userId } } }); // photos can show a home, a car or a face

    // Trade: withdraw pending quotes and take the profile out of search.
    await tx.quote.updateMany({ where: { tradeId: userId, status: "submitted" }, data: { status: "withdrawn" } });
    if (u.role === "trade") {
      await tx.tradeProfile.update({ where: { userId }, data: { businessName: "Deleted trade", bio: "", trades: [], postcode: "", dayRate: null } });
      await tx.verification.updateMany({ where: { tradeId: userId }, data: { reference: null, label: "[removed]", note: null } });
      await tx.verificationDocument.deleteMany({ where: { verification: { tradeId: userId } } });
    }

    // Messages stay for the other party (it's their record too) but moderation copies are dropped.
    await tx.message.updateMany({ where: { senderId: userId }, data: { originalBody: null } });
    await tx.notification.deleteMany({ where: { userId } });
    await tx.session.deleteMany({ where: { userId } });
    await tx.emailToken.deleteMany({ where: { userId } });
    await tx.user.update({
      where: { id: userId },
      data: {
        status: "deleted", deletedAt: new Date(), name: "Deleted user", email: `deleted-${userId}@deleted.invalid`, phone: null, postcode: "",
        whatsappOptIn: false, passwordHash: await hashPassword(randomToken()),
      },
    });
    await audit(tx, userId, "account.deleted", userId, `${open.length} open job(s) cancelled`);
    return claimed;
  }, true);
  await executeRefunds(refunds);
}

/**
 * Storage limitation (UK GDPR Art. 5(1)(e)): delete data we no longer need. Run daily alongside the other jobs.
 * Periods are documented on the privacy page.
 */
export const RETENTION = { notificationsDays: 365, moderationCopyDays: 365, sessionsGraceDays: 0 } as const;
export async function purgeExpiredData() {
  const now = Date.now();
  const [sessions, emailTokens, limits, notes, copies, documents] = await Promise.all([
    prisma.session.deleteMany({ where: { expiresAt: { lt: new Date(now) } } }),
    prisma.emailToken.deleteMany({ where: { expiresAt: { lt: new Date(now) } } }),
    prisma.rateLimit.deleteMany({ where: { resetAt: { lt: new Date(now) } } }),
    prisma.notification.deleteMany({ where: { read: true, createdAt: { lt: new Date(now - RETENTION.notificationsDays * 864e5) } } }),
    prisma.message.updateMany({ where: { originalBody: { not: null }, reviewed: true, createdAt: { lt: new Date(now - RETENTION.moderationCopyDays * 864e5) } }, data: { originalBody: null } }),
    // ID and insurance images are only needed for the check; the outcome, type and expiry stay on the Verification row.
    prisma.verificationDocument.deleteMany({ where: { verification: { reviewedAt: { lt: new Date(now - DOCUMENT_RETENTION_DAYS * 864e5) } } } }),
  ]);
  return { sessions: sessions.count, emailTokens: emailTokens.count, rateLimits: limits.count, notifications: notes.count, moderationCopies: copies.count, documents: documents.count };
}
