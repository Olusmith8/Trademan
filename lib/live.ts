import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import type { User } from "./types";

/**
 * Live-update topics. Each resolves to a short signature that changes whenever the data a page shows
 * changes; <LiveRefresh> polls /api/live and refreshes the page when the signature moves.
 *   reviews:trade:<tradeId>  a trade's reviews (public data: trade profile, trade portal)
 *   reviews:job:<jobId>      the review on one job (homeowner of that job, hired trade, admins)
 *   reviews:all              every review (admins)
 *   me                       the signed-in user's notifications (header bell, notifications page)
 *   inbox                    messages across the signed-in user's conversations
 *   thread:<threadId>        one conversation, incl. moderation and unlock/quote state (participants, admins)
 *   admin                    marketplace-wide counters behind the admin dashboard and sidebar badges (admins)
 */
async function reviewSignature(where: Prisma.ReviewWhereInput) {
  const [agg, replied, hidden] = await Promise.all([
    prisma.review.aggregate({ where, _count: { _all: true }, _max: { createdAt: true } }),
    prisma.review.count({ where: { ...where, reply: { not: null } } }),
    prisma.review.count({ where: { ...where, hidden: true } }),
  ]);
  return `${agg._count._all}.${agg._max.createdAt?.getTime() ?? 0}.${replied}.${hidden}`;
}

async function messageSignature(where: Prisma.MessageWhereInput) {
  const [agg, reviewed] = await Promise.all([
    prisma.message.aggregate({ where, _count: { _all: true }, _max: { createdAt: true } }),
    prisma.message.count({ where: { ...where, reviewed: true } }),
  ]);
  return `${agg._count._all}.${agg._max.createdAt?.getTime() ?? 0}.${reviewed}`;
}

export async function topicSignature(topic: string, user: User | null): Promise<string | null> {
  const [kind, scope, id] = topic.split(":");
  if (kind === "me") {
    if (!user) return null;
    const [agg, unread] = await Promise.all([
      prisma.notification.aggregate({ where: { userId: user.id }, _count: { _all: true }, _max: { createdAt: true } }),
      prisma.notification.count({ where: { userId: user.id, read: false } }),
    ]);
    return `${agg._count._all}.${agg._max.createdAt?.getTime() ?? 0}.${unread}`;
  }
  if (kind === "inbox") {
    if (!user) return null;
    const mine = { OR: [{ homeownerId: user.id }, { tradeId: user.id }] };
    const [threads, msgs] = await Promise.all([prisma.thread.count({ where: mine }), messageSignature({ thread: mine })]);
    return `${threads}.${msgs}`;
  }
  if (kind === "thread") {
    const threadId = scope;
    if (!user || !threadId) return null;
    const t = await prisma.thread.findUnique({ where: { id: threadId }, select: { homeownerId: true, tradeId: true, jobId: true } });
    if (!t || (user.role !== "admin" && user.id !== t.homeownerId && user.id !== t.tradeId)) return null;
    const [msgs, unlock, quote, job] = await Promise.all([
      messageSignature({ threadId }),
      prisma.unlock.findUnique({ where: { jobId_tradeId: { jobId: t.jobId, tradeId: t.tradeId } }, select: { status: true } }),
      prisma.quote.findFirst({ where: { jobId: t.jobId, tradeId: t.tradeId }, orderBy: { createdAt: "desc" }, select: { status: true } }),
      prisma.job.findUnique({ where: { id: t.jobId }, select: { status: true } }),
    ]);
    return `${msgs}.${unlock?.status ?? "-"}.${quote?.status ?? "-"}.${job?.status ?? "-"}`;
  }
  if (kind === "admin") {
    if (user?.role !== "admin") return null;
    const [jobs, users, suspended, quotes, unlocks, disputes, flagged, verifications, reviews] = await Promise.all([
      prisma.job.aggregate({ _count: { _all: true }, _max: { updatedAt: true } }),
      prisma.user.count(),
      prisma.user.count({ where: { status: "suspended" } }),
      prisma.quote.groupBy({ by: ["status"], _count: { _all: true } }),
      prisma.unlock.groupBy({ by: ["status"], _count: { _all: true } }),
      prisma.dispute.groupBy({ by: ["status"], _count: { _all: true } }),
      prisma.message.count({ where: { flagged: true, reviewed: false } }),
      prisma.verification.groupBy({ by: ["status"], _count: { _all: true } }),
      reviewSignature({}),
    ]);
    const g = (rows: { status: string; _count: { _all: number } }[]) => rows.map((r) => `${r.status}${r._count._all}`).sort().join("");
    return [jobs._count._all, jobs._max.updatedAt?.getTime() ?? 0, users, suspended, g(quotes), g(unlocks), g(disputes), flagged, g(verifications), reviews].join(".");
  }
  if (kind !== "reviews") return null;
  if (scope === "trade" && id) return reviewSignature({ tradeId: id });
  if (scope === "all") return user?.role === "admin" ? reviewSignature({}) : null;
  if (scope === "job" && id && user) {
    const job = await prisma.job.findUnique({ where: { id }, select: { homeownerId: true, hiredTradeId: true } });
    if (!job || (user.role !== "admin" && user.id !== job.homeownerId && user.id !== job.hiredTradeId)) return null;
    return reviewSignature({ jobId: id });
  }
  return null;
}
