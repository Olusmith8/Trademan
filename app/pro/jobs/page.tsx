import Link from "next/link";
import WhatsAppButton, { tradeIntro } from "@/components/WhatsAppButton";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { Back, Empty, JobStatusBadge, QuoteStatusBadge, ago, priceRange } from "@/components/ui";
import { raiseDispute, tradeCompleteJob } from "@/app/actions";

export const metadata = { title: "My quotes & jobs" };

export default async function ProJobs() {
  const user = await requireUser("trade", "/pro/jobs");
  const quotes = await prisma.quote.findMany({
    where: { tradeId: user.id },
    orderBy: { createdAt: "desc" },
    include: { trade: { select: { businessName: true } }, job: { include: { homeowner: { select: { name: true, phone: true, whatsappOptIn: true } }, unlocks: { where: { tradeId: user.id, status: "paid" }, select: { id: true } }, threads: { where: { tradeId: user.id }, select: { id: true } }, disputes: { where: { status: "open" }, select: { id: true } } } } },
  });
  const groups: [string, typeof quotes][] = [
    ["Hired — in progress", quotes.filter((q) => q.status === "hired" && q.job.status !== "completed")],
    ["Completed", quotes.filter((q) => q.status === "hired" && q.job.status === "completed")],
    ["Awaiting homeowner", quotes.filter((q) => q.status === "submitted")],
    ["Closed", quotes.filter((q) => ["declined", "withdrawn"].includes(q.status))],
  ];
  return (
    <div className="space-y-8">
      <h1 className="h1">My quotes & jobs</h1>
      {quotes.length === 0 && <Empty title="No quotes yet" action={{ href: "/pro/leads", label: "Browse leads" }} />}
      {groups.filter(([, list]) => list.length).map(([title, list]) => (
        <section key={title}>
          <h2 className="h2">{title} ({list.length})</h2>
          <div className="mt-3 space-y-2">
            {list.map((q) => {
              const job = q.job;
              const thread = job.threads[0];
              const dispute = job.disputes[0];
              return (
                <div key={q.id} className="card p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Link href={`/pro/leads/${job.id}`} className="font-semibold hover:underline">{job.title}</Link>
                    <div className="flex gap-1"><QuoteStatusBadge status={q.status} /><JobStatusBadge status={job.status} awaiting={job.tradeCompletedAt} /></div>
                  </div>
                  <p className="muted">{priceRange(q.priceLow, q.priceHigh)} · quoted {ago(q.createdAt)}</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {q.status === "hired" && job.status === "hired" && job.tradeCompletedAt && <span className="text-xs font-semibold text-amber-700">Waiting for the homeowner to confirm</span>}
                    {q.status === "hired" && job.status === "hired" && !job.tradeCompletedAt && !dispute && <form action={tradeCompleteJob}><Back to="/pro/jobs" /><input type="hidden" name="jobId" value={job.id} /><button className="btn-brand btn-sm">✔ Mark job complete</button></form>}
                    {thread && <Link href={`/messages/${thread.id}`} className="btn-ghost btn-sm">Messages</Link>}
                    {(q.status === "hired" || (q.status === "submitted" && job.unlocks.length > 0)) && job.status !== "completed" && <WhatsAppButton to={job.homeowner} label={job.homeowner.name.split(" ")[0]} text={tradeIntro(job.homeowner.name, { name: user.name, businessName: q.trade.businessName }, job.title)} size="sm" />}
                    {q.status === "submitted" && <span className="self-center text-xs text-slate-500">Mark complete unlocks once the homeowner accepts your quote</span>}
                    {dispute && <span className="text-xs font-semibold text-amber-700">⚠ Dispute open</span>}
                    {q.status === "hired" && !dispute && (
                      <details><summary className="btn-sm btn cursor-pointer text-slate-500">Report a problem</summary>
                        <form action={raiseDispute} className="mt-2 flex gap-2"><Back to="/pro/jobs" /><input type="hidden" name="jobId" value={job.id} />
                          <input name="reason" required minLength={20} className="input" placeholder="e.g. Homeowner hasn't paid the agreed final invoice" /><button className="btn-danger btn-sm">Submit</button></form>
                      </details>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
