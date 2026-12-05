import { requireUser } from "@/lib/session";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { categoryIcon, categoryName } from "@/lib/catalog";
import { Back, JobStatusBadge, Stat, ago } from "@/components/ui";
import { adminRunRefunds } from "@/app/actions";

export const metadata = { title: "Admin overview" };

export default async function AdminHome() {
  await requireUser("admin"); // checked here, not only in the layout: layouts don't re-run on client navigation
  const live = { status: { not: "removed" as const } };
  const [totalJobs, liveJobs, withQuote, hired, last7, homeowners, trades, charged, refunded, openDisputes, flagged, pendingV, byCat, latest] = await Promise.all([
    prisma.job.count(),
    prisma.job.count({ where: live }),
    prisma.job.count({ where: { ...live, quotes: { some: {} } } }),
    prisma.job.count({ where: { status: { in: ["hired", "completed"] } } }),
    prisma.job.count({ where: { createdAt: { gte: new Date(Date.now() - 7 * 864e5) } } }),
    prisma.user.count({ where: { role: "homeowner" } }),
    prisma.tradeProfile.count(),
    prisma.unlock.aggregate({ where: { status: "paid" }, _sum: { amountPence: true }, _count: { _all: true } }),
    prisma.unlock.aggregate({ where: { status: "refunded" }, _sum: { amountPence: true }, _count: { _all: true } }),
    prisma.dispute.count({ where: { status: "open" } }),
    prisma.message.count({ where: { flagged: true, reviewed: false } }),
    prisma.verification.count({ where: { status: "pending" } }),
    prisma.job.groupBy({ by: ["category"], where: live, _count: { _all: true }, orderBy: { _count: { category: "desc" } } }),
    prisma.job.findMany({ orderBy: { createdAt: "desc" }, take: 6 }),
  ]);
  const max = Math.max(1, ...byCat.map((x) => x._count._all));
  const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0) + "%";
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="h1">Marketplace overview</h1>
          <p className="muted mt-1 flex items-center gap-1.5"><span className="relative flex h-2 w-2"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" /><span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" /></span>Live · updated {new Date().toLocaleTimeString("en-GB", { timeZone: "Europe/London" })}</p>
        </div>
        <form action={adminRunRefunds}><Back to="/admin" /><button className="btn-ghost btn-sm">Run daily jobs (refunds & auto-confirm)</button></form>
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Jobs (7 days)" value={last7} hint={`${totalJobs} all time`} />
        <Stat label="Quote rate" value={pct(withQuote, liveJobs)} hint="jobs with ≥1 quote" />
        <Stat label="Hire rate" value={pct(hired, liveJobs)} hint="jobs hired or completed" />
        <Stat label="Homeowners / Trades" value={`${homeowners} / ${trades}`} />
        <Stat label="Unlock revenue" value={`£${((charged._sum.amountPence ?? 0) / 100).toFixed(2)}`} hint={`${charged._count._all} paid · £${((refunded._sum.amountPence ?? 0) / 100).toFixed(2)} refunded (${refunded._count._all})`} />
        <Stat label="Open disputes" value={openDisputes} />
        <Stat label="Flagged messages" value={flagged} hint="awaiting review" />
        <Stat label="Pending verifications" value={pendingV} />
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card p-5">
          <h2 className="h2">Jobs by trade</h2>
          <div className="mt-3 space-y-2">
            {byCat.map((x) => (
              <div key={x.category} className="flex items-center gap-2 text-sm">
                <span className="w-40 truncate">{categoryIcon(x.category)} {categoryName(x.category)}</span>
                <div className="h-3 flex-1 rounded bg-slate-100"><div className="h-3 rounded bg-brand-500" style={{ width: `${(x._count._all / max) * 100}%` }} /></div>
                <span className="w-6 text-right font-semibold">{x._count._all}</span>
              </div>
            ))}
          </div>
        </section>
        <section className="card p-5">
          <div className="flex justify-between"><h2 className="h2">Latest jobs</h2><Link href="/admin/jobs" className="link text-sm">All jobs</Link></div>
          <ul className="mt-3 divide-y divide-slate-100">
            {latest.map((j) => (
              <li key={j.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                <Link href={`/admin/jobs/${j.id}`} className="truncate hover:underline">{j.title}</Link>
                <span className="flex shrink-0 items-center gap-2"><JobStatusBadge status={j.status} awaiting={j.tradeCompletedAt} /><span className="muted text-xs">{ago(j.createdAt)}</span></span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
