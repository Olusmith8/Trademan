import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { conversation, jobPhotos } from "@/lib/queries";
import { JobPhotos } from "@/components/JobPhotos";
import { BUDGETS, TIMINGS, categoryName, skillLabel, label } from "@/lib/catalog";
import Conversation from "@/components/Conversation";
import { Back, JobStatusBadge, QuoteStatusBadge, ago, date, priceRange } from "@/components/ui";
import { adminRefundUnlock, adminRemoveJob, adminRestoreJob } from "@/app/actions";
import { Badge } from "@/components/ui";
import LiveRefresh from "@/components/LiveRefresh";

export default async function AdminJob({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const admin = await requireUser("admin");
  const job = await prisma.job.findUnique({
    where: { id },
    include: {
      homeowner: true,
      quotes: { orderBy: { createdAt: "asc" }, include: { trade: { select: { businessName: true } } } },
      threads: { select: { id: true } },
      disputes: { orderBy: { createdAt: "desc" }, include: { raisedBy: { select: { name: true } } } },
      unlocks: { orderBy: { createdAt: "asc" }, include: { trade: { select: { businessName: true } } } },
    },
  });
  if (!job) notFound();
  const photos = await jobPhotos(job.id);
  const owner = job.homeowner;
  const { quotes, disputes } = job;
  const [threads, events] = await Promise.all([
    Promise.all(job.threads.map((t) => conversation(t.id))).then((ts) => ts.filter((t) => t !== null)),
    prisma.auditEvent.findMany({ where: { target: id }, orderBy: { createdAt: "desc" }, include: { actor: { select: { name: true } } } }),
  ]);
  const back = `/admin/jobs/${id}`;
  return (
    <div className="space-y-6">
      <Link href="/admin/jobs" className="link text-sm">← All jobs</Link>
      <div className="card p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2"><h1 className="h1">{job.title}</h1><JobStatusBadge status={job.status} awaiting={job.tradeCompletedAt} /></div>
            <p className="muted">{job.id} · {categoryName(job.category)}{job.skill ? ` · ${skillLabel(job.skill)}` : ""} · {job.postcode} · {label(BUDGETS, job.budget)} · {label(TIMINGS, job.timing)} · posted {date(job.createdAt)}, updated {ago(job.updatedAt)}</p>
            <p className="mt-1 text-sm">Homeowner: <b>{owner?.name}</b> · {owner?.email} · {owner?.phone}</p>
          </div>
          {job.status === "removed" ? (
            <form action={adminRestoreJob}><Back to={back} /><input type="hidden" name="jobId" value={id} /><button className="btn-ghost btn-sm">Restore job</button></form>
          ) : (
            <form action={adminRemoveJob} className="flex gap-2"><Back to={back} /><input type="hidden" name="jobId" value={id} />
              <input name="reason" required placeholder="Removal reason" className="input w-56" /><button className="btn-danger btn-sm">Remove</button></form>
          )}
        </div>
        {job.removedReason && <p className="mt-3 rounded bg-red-50 p-2 text-sm text-red-800">Removed: {job.removedReason}</p>}
        <p className="mt-4 whitespace-pre-line text-sm text-slate-700">{job.description}</p>
        {photos.length > 0 && <div className="mt-4"><JobPhotos photos={photos} view="admin" /></div>}
      </div>

      <section className="card overflow-x-auto">
        <h2 className="h2 p-4 pb-0">Quotes ({quotes.length})</h2>
        <table className="table mt-3">
          <thead><tr><th>Trade</th><th>Price</th><th>Duration</th><th>Status</th><th>Sent</th></tr></thead>
          <tbody>
            {quotes.map((q) => (
              <tr key={q.id}>
                <td><Link href={`/trades/${q.tradeId}`} className="link">{q.trade.businessName}</Link></td>
                <td>{priceRange(q.priceLow, q.priceHigh)}</td><td>{q.durationDays}d</td><td><QuoteStatusBadge status={q.status} /></td>
                <td>{ago(q.createdAt)}</td>
              </tr>
            ))}
            {quotes.length === 0 && <tr><td colSpan={5} className="text-center text-slate-500">No quotes.</td></tr>}
          </tbody>
        </table>
      </section>

      <section className="card overflow-x-auto">
        <h2 className="h2 p-4 pb-0">Unlock payments ({job.unlocks.filter((u) => u.status === "paid" || u.status === "refunded").length})</h2>
        <table className="table mt-3">
          <thead><tr><th>Trade</th><th>Amount</th><th>Status</th><th>Provider / ref</th><th>When</th><th></th></tr></thead>
          <tbody>
            {job.unlocks.map((u) => (
              <tr key={u.id}>
                <td>{u.trade.businessName}</td>
                <td>£{(u.amountPence / 100).toFixed(2)}</td>
                <td>
                  <Badge color={u.status === "paid" ? "green" : u.status === "refunded" ? "blue" : u.status === "pending" ? "amber" : "gray"}>{u.status}</Badge>
                  {u.refundReason && <div className="muted text-xs">{u.refundReason}</div>}
                  {u.refundError && <div className="text-xs text-red-700">Refund failed: {u.refundError}</div>}
                </td>
                <td className="text-xs">{u.provider}{u.paymentRef ? ` · ${u.paymentRef}` : ""}{u.refundRef ? ` · refund ${u.refundRef}` : ""}</td>
                <td>{ago(u.paidAt ?? u.createdAt)}</td>
                <td>{(u.status === "paid" || (u.status === "refunded" && u.refundError)) && (
                  <form action={adminRefundUnlock} className="flex gap-1"><Back to={back} /><input type="hidden" name="unlockId" value={u.id} />
                    <input name="reason" required placeholder="Reason" className="input w-32" /><button className="btn-ghost btn-sm">{u.status === "paid" ? "Refund" : "Retry refund"}</button></form>
                )}</td>
              </tr>
            ))}
            {job.unlocks.length === 0 && <tr><td colSpan={6} className="text-center text-slate-500">No unlocks.</td></tr>}
          </tbody>
        </table>
      </section>

      <section>
        {job.threads.length > 0 && <LiveRefresh topics={job.threads.slice(0, 5).map((t) => `thread:${t.id}`)} intervalMs={8000} />}
        <h2 className="h2">Conversations ({threads.length}) <span className="muted font-normal">— admin view shows original text of redacted messages</span></h2>
        <div className="mt-3 grid gap-4 lg:grid-cols-2">
          {threads.map((t) => (
            <div key={t.id} className="card p-4">
              <p className="mb-3 text-sm font-semibold">{owner.name} ↔ {t.trade.businessName}</p>
              <div className="max-h-96 overflow-y-auto rounded-lg bg-slate-50 p-3"><Conversation thread={t} viewerId={admin.id} admin /></div>
            </div>
          ))}
        </div>
      </section>

      {(disputes.length > 0 || events.length > 0) && (
        <section className="card p-5">
          <h2 className="h2">Disputes & audit trail</h2>
          <ul className="mt-3 space-y-2 text-sm">
            {disputes.map((d) => <li key={d.id}>⚠ <b>Dispute ({d.status})</b> by {d.raisedBy.name}, {ago(d.createdAt)}: {d.reason}{d.resolution && <> — <i>{d.resolution}</i></>} <Link href="/admin/disputes" className="link">Manage</Link></li>)}
            {events.map((e) => <li key={e.id}>🗒 {e.action} by {e.actor.name} · {ago(e.createdAt)}{e.detail && ` — ${e.detail}`}</li>)}
          </ul>
        </section>
      )}
    </div>
  );
}
