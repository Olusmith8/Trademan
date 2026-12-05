import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { paymentsLive } from "@/lib/payments";
import { STALE_UNLOCK_DAYS, unlockPriceLabel } from "@/lib/catalog";
import { Badge, date, gbp } from "@/components/ui";

export const metadata = { title: "Payments" };
const pounds = (p: number) => gbp(p / 100).replace(/(\.\d)$/, "$10");

export default async function Payments() {
  const user = await requireUser("trade", "/pro/payments");
  const unlocks = await prisma.unlock.findMany({
    where: { tradeId: user.id, status: { in: ["paid", "refunded"] } },
    orderBy: { createdAt: "desc" },
    include: { job: { select: { id: true, title: true } } },
  });
  const spent = unlocks.filter((u) => u.status === "paid").reduce((s, u) => s + u.amountPence, 0);
  const refunded = unlocks.filter((u) => u.status === "refunded").reduce((s, u) => s + u.amountPence, 0);
  return (
    <div className="space-y-6">
      <h1 className="h1">Payments</h1>
      <div className="grid gap-3 md:grid-cols-3">
        <div className="card p-5"><p className="muted">Price per lead</p><p className="text-3xl font-bold">{unlockPriceLabel}</p><p className="muted text-xs">Flat rate, every trade category</p></div>
        <div className="card p-5"><p className="muted">Spent on unlocks</p><p className="text-3xl font-bold">{pounds(spent)}</p></div>
        <div className="card p-5"><p className="muted">Refunded to you</p><p className="text-3xl font-bold">{pounds(refunded)}</p></div>
      </div>
      <p className="text-sm text-slate-600">No subscription or credits. You pay {unlockPriceLabel} only when you unlock a lead. It&apos;s refunded automatically if the homeowner cancels, the job is removed, or they don&apos;t reply or decide within {STALE_UNLOCK_DAYS} days.
        {!paymentsLive() && <> <Badge color="amber">Demo mode — no cards are charged</Badge></>}</p>
      <section className="card overflow-x-auto">
        <table className="table">
          <thead><tr><th>Job</th><th>Date</th><th>Amount</th><th>Status</th><th>Reference</th></tr></thead>
          <tbody>
            {unlocks.length === 0 && <tr><td colSpan={5} className="text-center text-slate-500">No unlocks yet. <Link href="/pro/leads" className="link">Browse leads</Link></td></tr>}
            {unlocks.map((u) => (
              <tr key={u.id}>
                <td><Link href={`/pro/leads/${u.job.id}`} className="link">{u.job.title}</Link></td>
                <td className="whitespace-nowrap">{date(u.paidAt ?? u.createdAt)}</td>
                <td>{pounds(u.amountPence)}</td>
                <td>{u.status === "paid" ? <Badge color="green">Paid</Badge> : <Badge color="blue">Refunded</Badge>}{u.refundReason && <div className="muted text-xs">{u.refundReason}</div>}</td>
                <td className="text-xs text-slate-500">{u.provider === "stripe" ? u.paymentRef : u.provider}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
