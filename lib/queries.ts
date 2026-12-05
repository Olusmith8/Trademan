import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { distanceMiles, postcodeArea } from "./postcodes";
import { CHECKOUT_HOLD_MINUTES, leadIsAvailable } from "./catalog";
import type { Review, Verification } from "./types";

const todayUtc = () => new Date(new Date().toISOString().slice(0, 10) + "T00:00:00.000Z");

export function isExpired(v: Pick<Verification, "expiresAt">) {
  return !!v.expiresAt && v.expiresAt < todayUtc();
}

export function badges(verifications: Verification[]) {
  const valid = (v: Verification) => v.status === "approved" && !isExpired(v);
  const ok = (kind: string) => verifications.some((v) => v.kind === kind && valid(v));
  return {
    id: ok("id"),
    insurance: ok("insurance"),
    insuranceExpired: verifications.some((v) => v.kind === "insurance" && v.status === "approved" && isExpired(v)),
    qualifications: verifications.filter((v) => v.kind === "qualification" && valid(v)).map((v) => v.label),
    verified: ok("id") && ok("insurance"),
  };
}
export type Badges = ReturnType<typeof badges>;

type Ratings = Pick<Review, "quality" | "reliability" | "value" | "tidiness">;
export function ratingSummary(reviews: Ratings[]) {
  const avg = (k: keyof Ratings) => (reviews.length ? reviews.reduce((s, r) => s + r[k], 0) / reviews.length : 0);
  const dims = { quality: avg("quality"), reliability: avg("reliability"), value: avg("value"), tidiness: avg("tidiness") };
  const overall = reviews.length ? (dims.quality + dims.reliability + dims.value + dims.tidiness) / 4 : 0;
  return { count: reviews.length, overall, dims };
}
export const reviewScore = (r: Ratings) => (r.quality + r.reliability + r.value + r.tidiness) / 4;

/** Everything needed to render a trade card (rating, badges) in one query. */
export const tradeCardInclude = {
  user: true,
  verifications: true,
  reviews: { where: { hidden: false }, select: { quality: true, reliability: true, value: true, tidiness: true } },
} satisfies Prisma.TradeProfileInclude;
export type TradeCardProfile = Prisma.TradeProfileGetPayload<{ include: typeof tradeCardInclude }>;

export async function searchTrades(opts: { category?: string; skill?: string; postcode?: string; q?: string; verifiedOnly?: boolean; sort?: string }) {
  const where: Prisma.TradeProfileWhereInput = { user: { status: "active", emailVerifiedAt: { not: null } } };
  if (opts.category) where.trades = { has: opts.category };
  if (opts.skill) where.skills = { has: opts.skill };
  // A Member ID typed with or without the prefix ("TMC-100004", "tmc100004", "100004") finds that trade.
  const member = opts.q && /^\s*(?:tmc)?[\s-]?(\d{6,})\s*$/i.exec(opts.q);
  if (opts.q) where.OR = [
    ...(member ? [{ memberId: `TMC-${member[1]}` }] : [{ memberId: { contains: opts.q.trim(), mode: "insensitive" as const } }]),
    { businessName: { contains: opts.q, mode: "insensitive" } },
    { bio: { contains: opts.q, mode: "insensitive" } },
    { user: { name: { contains: opts.q, mode: "insensitive" } } },
  ];
  const rows = await prisma.tradeProfile.findMany({ where, include: tradeCardInclude, take: 200 });
  let list = rows.map((profile) => ({
    profile, user: profile.user, distance: opts.postcode ? distanceMiles(opts.postcode, profile.postcode) : null,
    stats: ratingSummary(profile.reviews), badges: badges(profile.verifications),
  }));
  if (opts.postcode) list = list.filter((c) => c.distance !== null && c.distance <= c.profile.radiusMiles + 5);
  if (opts.verifiedOnly) list = list.filter((c) => c.badges.verified);
  const sort = opts.sort ?? "best";
  const score = (c: (typeof list)[number]) =>
    c.stats.overall * Math.min(1, c.stats.count / 5) * 2 + (c.badges.verified ? 2 : 0) + Math.max(0, 1 - c.profile.responseHours / 24);
  list.sort((a, b) =>
    sort === "distance" ? (a.distance ?? 999) - (b.distance ?? 999) : sort === "reviews" ? b.stats.count - a.stats.count : score(b) - score(a));
  return list;
}

export async function tradeOverview(tradeId: string) {
  const [quotesSent, hires, completed] = await Promise.all([
    prisma.quote.count({ where: { tradeId } }),
    prisma.quote.count({ where: { tradeId, status: "hired" } }),
    prisma.job.count({ where: { hiredTradeId: tradeId, status: "completed" } }),
  ]);
  return { quotesSent, hires, completed };
}

export async function leadsForTrade(tradeId: string) {
  const profile = await prisma.tradeProfile.findUnique({ where: { userId: tradeId } });
  if (!profile) return [];
  const jobs = await prisma.job.findMany({
    where: { status: { in: ["open", "shortlisting"] }, category: { in: profile.trades }, homeowner: { emailVerifiedAt: { not: null }, status: "active" } }, // unconfirmed and suspended homeowners' jobs stay hidden
    include: {
      quotes: { where: { status: { not: "withdrawn" } }, select: { id: true, tradeId: true, status: true } },
      unlocks: { where: { status: { in: ["pending", "paid", "refunded"] } }, select: { tradeId: true, status: true, createdAt: true } },
      _count: { select: { photos: true } },
    },
    orderBy: { createdAt: "desc" },
    take: 500,
  });
  return jobs
    .map((job) => {
      const holdCutoff = Date.now() - CHECKOUT_HOLD_MINUTES * 60_000;
      const consumed = job.unlocks.filter((u) => u.tradeId !== tradeId && (u.status !== "pending" || u.createdAt.getTime() > holdCutoff));
      const myUnlock = job.unlocks.find((u) => u.tradeId === tradeId && u.status !== "pending");
      return {
        job, distance: distanceMiles(profile.postcode, job.postcode), skillMatch: !!job.skill && profile.skills.includes(job.skill), unlockCount: consumed.length + (myUnlock ? 1 : 0),
        available: leadIsAvailable(consumed.length), unlocked: myUnlock?.status === "paid",
        mine: myUnlock ? { status: myUnlock.status, quote: job.quotes.find((q) => q.tradeId === tradeId) } : undefined,
      };
    })
    // Fully-unlocked jobs disappear from the feed; trades who unlocked still see theirs.
    .filter((l) => l.distance !== null && l.distance <= profile.radiusMiles && (l.mine || l.available) && (l.mine || l.skillMatch || !inSkillWindow(l.job)))
    // Jobs that match your skills first, then newest.
    .sort((a, b) => Number(b.skillMatch) - Number(a.skillMatch) || b.job.createdAt.getTime() - a.job.createdAt.getTime());
}

/** True while a job is kept to trades with its skill (see notifyMatchingTrades). */
export const inSkillWindow = (job: { skillOnlyUntil: Date | null }) => !!job.skillOnlyUntil && job.skillOnlyUntil.getTime() > Date.now();
export const openLeadCount = async (tradeId: string) =>
  (await leadsForTrade(tradeId)).filter((l) => !l.mine && l.available).length;

export async function threadsFor(userId: string) {
  const threads = await prisma.thread.findMany({
    where: { OR: [{ homeownerId: userId }, { tradeId: userId }] },
    include: {
      job: { select: { title: true } },
      homeowner: { select: { name: true } },
      trade: { select: { businessName: true } },
      messages: { orderBy: { createdAt: "desc" }, take: 1 },
    },
  });
  return threads
    .map((t) => ({ thread: t, last: t.messages[0], other: userId === t.homeownerId ? t.trade.businessName : t.homeowner.name }))
    .sort((a, b) => (b.last?.createdAt ?? b.thread.createdAt).getTime() - (a.last?.createdAt ?? a.thread.createdAt).getTime());
}

/** Conversation with sender display names resolved (trade side shows business name). */
export async function conversation(threadId: string) {
  return prisma.thread.findUnique({
    where: { id: threadId },
    include: {
      job: true,
      homeowner: true,
      trade: { include: { user: true } },
      messages: { orderBy: { createdAt: "asc" } },
    },
  });
}
export type ConversationThread = NonNullable<Awaited<ReturnType<typeof conversation>>>;

export { postcodeArea };

export type PhotoVariant = "original" | "blurred";
/**
 * Which copy of a job photo this person may see, or null if none (the route then answers 404, so photo ids can't be probed).
 * Homeowner (their own job) and admins: the original (or the blurred copy if they ask, to see what trades see).
 * Trades: the original once they've paid to unlock the job; the blurred copy while the job is a lead they could open
 * (same rules as the lead page) or once they've been involved with it; otherwise nothing.
 */
export async function photoVariantFor(viewer: { id: string; role: string } | null, photoId: string, want?: PhotoVariant): Promise<PhotoVariant | null> {
  if (!viewer) return null;
  const p = await prisma.jobPhoto.findUnique({
    where: { id: photoId },
    select: { job: { select: { id: true, homeownerId: true, status: true, category: true, skill: true, skillOnlyUntil: true, homeowner: { select: { emailVerifiedAt: true, status: true } } } } },
  });
  if (!p) return null;
  const job = p.job;
  if (viewer.role === "admin" || job.homeownerId === viewer.id) return want === "blurred" ? "blurred" : "original";
  if (viewer.role !== "trade" || job.status === "removed") return null;
  const [t, mine, quoted, consumed] = await Promise.all([
    prisma.tradeProfile.findUnique({ where: { userId: viewer.id }, select: { trades: true, skills: true } }),
    prisma.unlock.findUnique({ where: { jobId_tradeId: { jobId: job.id, tradeId: viewer.id } }, select: { status: true } }),
    prisma.quote.count({ where: { jobId: job.id, tradeId: viewer.id } }),
    prisma.unlock.count({ where: { jobId: job.id, tradeId: { not: viewer.id }, OR: [{ status: { in: ["paid", "refunded"] } }, { status: "pending", createdAt: { gt: new Date(Date.now() - CHECKOUT_HOLD_MINUTES * 60_000) } }] } }),
  ]);
  if (!t) return null;
  if (mine?.status === "paid") return want === "blurred" ? "blurred" : "original";
  if (mine?.status === "refunded" || quoted) return "blurred";
  const skillMatch = !!job.skill && t.skills.includes(job.skill);
  const visibleLead = ["open", "shortlisting"].includes(job.status) && t.trades.includes(job.category) && !!job.homeowner.emailVerifiedAt && job.homeowner.status === "active"
    && leadIsAvailable(consumed) && (skillMatch || !inSkillWindow(job));
  return visibleLead ? "blurred" : null;
}

/** A job's photos without their bytes, in order. */
export const jobPhotos = (jobId: string) =>
  prisma.jobPhoto.findMany({ where: { jobId }, orderBy: { position: "asc" }, select: { id: true, width: true, height: true, redactions: true } });
export type JobPhotoMeta = Awaited<ReturnType<typeof jobPhotos>>[number];
