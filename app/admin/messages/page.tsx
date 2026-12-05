import { requireUser } from "@/lib/session";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { Back, Badge, ago } from "@/components/ui";
import { adminReviewMessage } from "@/app/actions";

export const metadata = { title: "Admin · Flagged messages" };

export default async function AdminMessages({ searchParams }: { searchParams: Promise<{ all?: string }> }) {
  await requireUser("admin"); // checked here, not only in the layout: layouts don't re-run on client navigation
  const all = (await searchParams).all === "1";
  const msgs = await prisma.message.findMany({
    where: { flagged: true, ...(all ? {} : { reviewed: false }) },
    orderBy: { createdAt: "desc" }, take: 200,
    include: { sender: { select: { name: true } }, thread: { include: { job: { select: { id: true, title: true } }, trade: { select: { businessName: true } } } } },
  });
  return (
    <div>
      <div className="flex items-center justify-between">
        <h1 className="h1">Flagged messages</h1>
        <Link href={all ? "/admin/messages" : "/admin/messages?all=1"} className="link text-sm">{all ? "Show unreviewed only" : "Include reviewed"}</Link>
      </div>
      <p className="muted">Auto-flagged: off-platform payment language (cash only, pay me direct, bank transfer upfront) and contact details shared before an unlock.</p>
      <div className="mt-4 space-y-3">
        {msgs.length === 0 && <p className="card p-6 text-center text-slate-500">Nothing to review.</p>}
        {msgs.map((m) => {
          const t = m.thread;
          const job = t.job;
          const sender = m.senderId === t.tradeId ? t.trade.businessName : m.sender.name;
          return (
            <div key={m.id} className="card p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span><b>{sender}</b> on <Link href={`/admin/jobs/${job?.id}`} className="link">{job?.title}</Link> · {ago(m.createdAt)}</span>
                <span className="flex gap-1"><Badge color="red">⚑ {m.flagReason}</Badge>{m.reviewed && <Badge>Reviewed</Badge>}</span>
              </div>
              <p className="mt-2 rounded bg-slate-50 p-2 text-sm">{m.originalBody ?? m.body}</p>
              {m.originalBody && <p className="muted mt-1 text-xs">Recipient saw: {m.body}</p>}
              {!m.reviewed && (
                <form action={adminReviewMessage} className="mt-3 flex gap-2"><Back to="/admin/messages" /><input type="hidden" name="messageId" value={m.id} />
                  <button name="action" value="ok" className="btn-ghost btn-sm">Mark OK</button>
                  <button name="action" value="hide" className="btn-danger btn-sm">Remove message</button>
                  {job && <Link href={`/admin/jobs/${job.id}`} className="btn-sm btn text-slate-600">View full conversation</Link>}
                </form>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
