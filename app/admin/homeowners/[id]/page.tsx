import { requireUser } from "@/lib/session";
import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { categoryName } from "@/lib/catalog";
import { reviewScore } from "@/lib/queries";
import { Badge, JobStatusBadge, Stars, Stat, ago, date } from "@/components/ui";
import { StatusBadge, UserStatusForm } from "../../_components/people";

export const metadata = { title: "Admin · Homeowner" };

export default async function AdminHomeowner({ params }: { params: Promise<{ id: string }> }) {
  await requireUser("admin"); // checked here, not only in the layout: layouts don't re-run on client navigation
  const { id } = await params;
  const u = await prisma.user.findUnique({
    where: { id },
    include: {
      jobs: {
        orderBy: { createdAt: "desc" },
        include: { hiredTrade: { select: { id: true, trade: { select: { businessName: true } } } }, _count: { select: { quotes: true } }, unlocks: { where: { status: { in: ["paid", "refunded"] } }, select: { id: true } } },
      },
      disputesRaised: { orderBy: { createdAt: "desc" }, include: { job: { select: { title: true } } } },
      reviewsWritten: { orderBy: { createdAt: "desc" }, include: { trade: { select: { userId: true, businessName: true } }, job: { select: { title: true } } } },
    },
  });
  if (!u || u.role !== "homeowner") notFound();
  const live = u.jobs.filter((j) => ["open", "shortlisting", "hired"].includes(j.status)).length;
  const hired = u.jobs.filter((j) => j.status === "hired" || j.status === "completed").length;

  return (
    <div className="space-y-6">
      <div>
        <Link href="/admin/homeowners" className="link text-sm">← All homeowners</Link>
        <div className="card mt-2 p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="h1 flex items-center gap-2">{u.name} <StatusBadge status={u.status} /></h1>
              <p className="muted mt-1">Homeowner · {u.email} · 📞 {u.phone ?? "—"} · {u.postcode} · joined {date(u.createdAt)}</p>
            </div>
            <UserStatusForm userId={u.id} status={u.status} back={`/admin/homeowners/${u.id}`} />
          </div>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-4">
        <Stat label="Jobs posted" value={u.jobs.length} /><Stat label="Live jobs" value={live} />
        <Stat label="Hired a trade" value={hired} /><Stat label="Disputes raised" value={u.disputesRaised.length} />
      </div>

      <section className="card overflow-x-auto">
        <h2 className="h2 p-4 pb-0">Jobs ({u.jobs.length})</h2>
        <table className="table mt-3">
          <thead><tr><th>Job</th><th>Trade</th><th>Status</th><th>Unlocks</th><th>Quotes</th><th>Hired</th><th>Posted</th></tr></thead>
          <tbody>
            {u.jobs.map((j) => (
              <tr key={j.id}>
                <td><Link href={`/admin/jobs/${j.id}`} className="link">{j.title}</Link><div className="muted text-xs">{j.postcode}</div></td>
                <td>{categoryName(j.category)}</td><td><JobStatusBadge status={j.status} awaiting={j.tradeCompletedAt} /></td>
                <td>{j.unlocks.length}/2</td><td>{j._count.quotes}</td>
                <td>{j.hiredTrade ? <Link href={`/admin/trades/${j.hiredTrade.id}`} className="link">{j.hiredTrade.trade?.businessName}</Link> : "—"}</td>
                <td className="whitespace-nowrap">{ago(j.createdAt)}</td>
              </tr>
            ))}
            {u.jobs.length === 0 && <tr><td colSpan={7} className="text-center text-slate-500">No jobs posted.</td></tr>}
          </tbody>
        </table>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card p-4">
          <h2 className="h2">Disputes ({u.disputesRaised.length})</h2>
          <ul className="mt-3 space-y-3 text-sm">
            {u.disputesRaised.map((d) => (
              <li key={d.id} className="border-t border-slate-100 pt-3 first:border-0 first:pt-0">
                <div className="flex justify-between gap-2"><Link href={`/admin/jobs/${d.jobId}`} className="link">{d.job.title}</Link><Badge color={d.status === "open" ? "red" : "gray"}>{d.status}</Badge></div>
                <p className="mt-1 text-slate-700">{d.reason}</p>
                {d.resolution && <p className="muted mt-1">Resolution: {d.resolution}</p>}
              </li>
            ))}
            {u.disputesRaised.length === 0 && <li className="muted">None.</li>}
          </ul>
        </section>
        <section className="card p-4">
          <h2 className="h2">Reviews written ({u.reviewsWritten.length})</h2>
          <ul className="mt-3 space-y-3 text-sm">
            {u.reviewsWritten.map((r) => (
              <li key={r.id} className="border-t border-slate-100 pt-3 first:border-0 first:pt-0">
                <div className="flex justify-between gap-2"><span><Link href={`/admin/trades/${r.trade.userId}`} className="link">{r.trade.businessName}</Link> <span className="muted">· {r.job.title}</span></span><Stars value={reviewScore(r)} /></div>
                <p className="mt-1 text-slate-700">{r.comment}</p>
                {r.hidden && <Badge color="red">Hidden</Badge>}
              </li>
            ))}
            {u.reviewsWritten.length === 0 && <li className="muted">None.</li>}
          </ul>
        </section>
      </div>
    </div>
  );
}
