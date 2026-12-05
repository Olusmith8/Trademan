import { requireUser } from "@/lib/session";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { Back, Badge, JobStatusBadge, ago } from "@/components/ui";
import { adminResolveDispute } from "@/app/actions";

export const metadata = { title: "Admin · Disputes" };

export default async function AdminDisputes() {
  await requireUser("admin"); // checked here, not only in the layout: layouts don't re-run on client navigation
  const disputes = await prisma.dispute.findMany({
    orderBy: [{ status: "asc" }, { createdAt: "desc" }],
    include: { raisedBy: { select: { name: true } }, job: { include: { homeowner: { select: { name: true } }, hiredTrade: { select: { trade: { select: { businessName: true } } } } } } },
  });
  return (
    <div>
      <h1 className="h1">Disputes</h1>
      <div className="mt-4 space-y-3">
        {disputes.length === 0 && <p className="card p-6 text-center text-slate-500">No disputes.</p>}
        {disputes.map((d) => {
          const job = d.job;
          return (
            <div key={d.id} className={`card p-5 ${d.status === "open" ? "border-l-4 border-amber-500" : ""}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Link href={`/admin/jobs/${job.id}`} className="font-semibold hover:underline">{job.title}</Link>
                <span className="flex gap-1"><JobStatusBadge status={job.status} /><Badge color={d.status === "open" ? "amber" : "green"}>{d.status}</Badge></span>
              </div>
              <p className="muted">Raised by {d.raisedBy.name} · {ago(d.createdAt)} · Homeowner {job.homeowner.name}{job.hiredTrade?.trade && ` · Trade ${job.hiredTrade.trade.businessName}`}</p>
              <p className="mt-2 text-sm">{d.reason}</p>
              {d.status === "open" ? (
                <form action={adminResolveDispute} className="mt-3 space-y-2"><Back to="/admin/disputes" /><input type="hidden" name="disputeId" value={d.id} />
                  <textarea name="resolution" required rows={2} className="input" placeholder="Resolution sent to both parties" />
                  <div className="flex items-center gap-4"><label className="flex items-center gap-2 text-sm"><input type="checkbox" name="refund" /> Refund the £2.50 unlock fees for this job</label><button className="btn-brand btn-sm">Resolve</button></div>
                </form>
              ) : <p className="mt-2 rounded bg-emerald-50 p-2 text-sm text-emerald-800">Resolution: {d.resolution}</p>}
            </div>
          );
        })}
      </div>
    </div>
  );
}
