import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { badges, leadsForTrade, ratingSummary, tradeOverview } from "@/lib/queries";
import { refundStaleUnlocks, releaseSkillLeads } from "@/lib/domain";
import { MAX_UNLOCKS_PER_JOB, categoryIcon, unlockPriceLabel } from "@/lib/catalog";
import { Stat, Stars, ago } from "@/components/ui";

export const metadata = { title: "Trade dashboard" };

export default async function ProDashboard() {
  const user = await requireUser("trade", "/pro");
  // Opportunistic fair-lead refund sweep (a scheduled job in production).
  await refundStaleUnlocks();
  await releaseSkillLeads();
  const [t, overview, leads, spentAgg] = await Promise.all([
    prisma.tradeProfile.findUniqueOrThrow({ where: { userId: user.id }, include: { verifications: true, reviews: { where: { hidden: false } } } }),
    tradeOverview(user.id),
    leadsForTrade(user.id),
    prisma.unlock.aggregate({ where: { tradeId: user.id, status: "paid" }, _sum: { amountPence: true }, _count: { _all: true } }),
  ]);
  const stats = ratingSummary(t.reviews);
  const b = badges(t.verifications);
  const open = leads.filter((l) => !l.mine && l.available);
  const winRate = overview.quotesSent ? Math.round((overview.hires / overview.quotesSent) * 100) : 0;
  const missing = t.verifications.filter((v) => v.status === "missing" || v.status === "rejected");
  return (
    <div className="space-y-6">
      <div><h1 className="h1">{t.businessName}</h1><p className="muted">Welcome back, {user.name.split(" ")[0]}. <span className="whitespace-nowrap">Member ID <strong className="font-mono text-slate-700">{t.memberId}</strong></span></p></div>
      {(!b.verified || missing.length > 0) && (
        <div className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900 ring-1 ring-amber-200">
          <b>Get the Verified badge.</b> Verified trades are ranked higher and win more work. {b.insuranceExpired && "Your insurance has expired. "}
          <Link href="/pro/profile" className="link">Complete verification →</Link>
        </div>
      )}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="New leads" value={open.length} hint="matching your trades & radius" />
        <Stat label="Win rate" value={`${winRate}%`} hint={`${overview.hires} hires / ${overview.quotesSent} quotes`} />
        <Stat label="Rating" value={stats.count ? <span className="flex items-center gap-2">{stats.overall.toFixed(1)} <Stars value={stats.overall} /></span> : "—"} hint={`${stats.count} reviews`} />
        <Stat label="Leads unlocked" value={spentAgg._count._all} hint={`£${((spentAgg._sum.amountPence ?? 0) / 100).toFixed(2)} spent at ${unlockPriceLabel} each`} />
      </div>
      <section>
        <div className="flex items-center justify-between"><h2 className="h2">Latest leads</h2><Link href="/pro/leads" className="link text-sm">See all</Link></div>
        <div className="mt-3 space-y-2">
          {open.length === 0 && <p className="muted card p-6 text-center">No new leads right now. Try widening your radius in your profile.</p>}
          {open.slice(0, 5).map((l) => (
            <Link key={l.job.id} href={`/pro/leads/${l.job.id}`} className="card flex items-center gap-3 p-4 hover:ring-brand-300">
              <span className="text-xl">{categoryIcon(l.job.category)}</span>
              <div className="flex-1"><p className="font-semibold">{l.job.title}</p><p className="muted">{l.job.postcode.split(" ")[0]} · {l.distance} mi · {ago(l.job.createdAt)}</p></div>
              <span className="text-sm text-slate-600">{MAX_UNLOCKS_PER_JOB - l.unlockCount} of {MAX_UNLOCKS_PER_JOB} unlocks left</span>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
