import { PrismaClient } from "@prisma/client";
import { seedDatabase } from "./seed-data";
import { hashPassword } from "../lib/auth-crypto";

const prisma = new PrismaClient();
const d = (v?: string) => (v ? new Date(v) : undefined);

async function main() {
  // The seed wipes every table and creates accounts with published demo passwords: never against production.
  if (process.env.NODE_ENV === "production" && process.env.ALLOW_DEMO_SEED !== "true") {
    throw new Error("Refusing to seed: this deletes all data and creates demo accounts. Set ALLOW_DEMO_SEED=true only for a throwaway demo database.");
  }
  const adminPassword = process.env.SEED_ADMIN_PASSWORD || "admin123";
  const db = seedDatabase({ demo: await hashPassword("password123"), admin: await hashPassword(adminPassword) });
  // Wipe in dependency order so the seed is re-runnable.
  await prisma.$transaction([
    prisma.session.deleteMany(), prisma.rateLimit.deleteMany(), prisma.auditEvent.deleteMany(), prisma.notification.deleteMany(), prisma.unlock.deleteMany(), prisma.dispute.deleteMany(), prisma.review.deleteMany(),
    prisma.message.deleteMany(), prisma.thread.deleteMany(), prisma.quote.deleteMany(), prisma.job.deleteMany(),
    prisma.verification.deleteMany(), prisma.tradeProfile.deleteMany(), prisma.user.deleteMany(),
  ]);

  await prisma.user.createMany({ data: db.users.map((u) => ({ ...u, createdAt: d(u.createdAt), emailVerifiedAt: d(u.createdAt) ?? new Date() })) });
  await prisma.tradeProfile.createMany({ data: db.trades.map(({ verifications, ...t }) => t) });
  await prisma.verification.createMany({
    data: db.trades.flatMap((t) => t.verifications.map((v) => ({ ...v, tradeId: t.userId, expiresAt: d(v.expiresAt), submittedAt: d(v.submittedAt) }))),
  });
  await prisma.job.createMany({ data: db.jobs.map((j) => ({ ...j, createdAt: d(j.createdAt), updatedAt: d(j.updatedAt), completedAt: d(j.completedAt) })) });
  await prisma.unlock.createMany({ data: db.unlocks.map((u) => ({ ...u, createdAt: d(u.createdAt), paidAt: d(u.paidAt), refundedAt: d(u.refundedAt) })) });
  await prisma.quote.createMany({ data: db.quotes.map((q) => ({ ...q, earliestStart: new Date(q.earliestStart), createdAt: d(q.createdAt) })) });
  await prisma.thread.createMany({ data: db.threads.map((t) => ({ ...t, createdAt: d(t.createdAt) })) });
  await prisma.message.createMany({ data: db.messages.map((m) => ({ ...m, reviewed: m.reviewed ?? false, createdAt: d(m.createdAt) })) });
  await prisma.review.createMany({ data: db.reviews.map((r) => ({ ...r, hidden: r.hidden ?? false, createdAt: d(r.createdAt) })) });
  await prisma.dispute.createMany({ data: db.disputes.map((x) => ({ ...x, createdAt: d(x.createdAt), resolvedAt: d(x.resolvedAt) })) });
  await prisma.notification.createMany({ data: db.notifications.map((n) => ({ ...n, createdAt: d(n.createdAt) })) });
  await prisma.auditEvent.createMany({ data: db.audit.map((a) => ({ ...a, createdAt: d(a.createdAt) })) });

  const counts = await Promise.all([prisma.user.count(), prisma.job.count(), prisma.quote.count(), prisma.review.count()]);
  console.log(`Seeded: ${counts[0]} users, ${counts[1]} jobs, ${counts[2]} quotes, ${counts[3]} reviews`);
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
