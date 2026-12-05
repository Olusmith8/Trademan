import { requireUser } from "@/lib/session";
import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { categoryName } from "@/lib/catalog";
import { badges, isExpired, ratingSummary, reviewScore } from "@/lib/queries";
import { Back, Badge, JobStatusBadge, QuoteStatusBadge, Stars, Stat, VerifiedBadges, ago, date, gbp, priceRange } from "@/components/ui";
import { adminRefundUnlock } from "@/app/actions";
import { StatusBadge, UserStatusForm, pounds } from "../../_components/people";

export const metadata = { title: "Admin · Trade" };

export default async function AdminTrade({ params }: { params: Promise<{ id: string }> }) {
  await requireUser("admin"); // checked here, not only in the layout: layouts don't re-run on client navigation
  const { id } = await params;
  const u = await prisma.user.findUnique({
    where: { id },
    include: {
      trade: {
        include: {
          verifications: { orderBy: { kind: "asc" } },
          unlocks: { orderBy: { createdAt: "desc" }, include: { job: { select: { id: true, title: true, status: true } } } },
          quotes: { orderBy: { createdAt: "desc" }, include: { job: { select: { id: true, title: true, status: true, tradeCompletedAt: true } } } },
          reviews: { orderBy: { createdAt: "desc" }, include: { job: { select: { title: true } }, homeowner: { select: { id: true, name: true } } } },
        },
      },
    },
  });
  if (!u || u.role !== "trade" || !u.trade) notFound();
  const t = u.trade;
  const back = `/admin/trades/${u.id}`;
  const b = badges(t.verifications);
  const r = ratingSummary(t.reviews.filter((x) => !x.hidden));
  const paid = t.unlocks.filter((x) => x.status === "paid");
  const refunded = t.unlocks.filter((x) => x.status === "refunded");
  const hires = t.quotes.filter((q) => q.status === "hired").length;

  return (
    <div className="space-y-6">
      <div>
        <Link href="/admin/trades" className="link text-sm">← All trades</Link>
        <div className="card mt-2 p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="h1 flex items-center gap-2">{t.businessName} <StatusBadge status={u.status} /></h1>
              <p className="muted mt-1"><span className="font-mono">{t.memberId}</span> · {u.name} · {u.email} · 📞 {u.phone ?? "—"} · joined {date(u.createdAt)}</p>
              <p className="mt-2 text-sm text-slate-700">{t.trades.map(categoryName).join(", ")} · {t.postcode} within {t.radiusMiles} mi · {t.yearsExperience} yrs experience{t.dayRate ? ` · ${gbp(t.dayRate)}/day` : ""}</p>
              <div className="mt-2"><VerifiedBadges b={b} /></div>
              <Link href={`/trades/${u.id}`} className="link mt-2 inline-block text-sm">View public profile ↗</Link>
            </div>
            <UserStatusForm userId={u.id} status={u.status} back={back} />
          </div>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-5">
        <Stat label="Leads unlocked" value={paid.length + refunded.length} hint={`${refunded.length} refunded`} />
        <Stat label="Net spend" value={pounds(paid.reduce((s, x) => s + x.amountPence, 0))} />
        <Stat label="Quotes sent" value={t.quotes.length} />
        <Stat label="Hires" value={hires} hint={t.quotes.length ? `${Math.round((hires / t.quotes.length) * 100)}% win rate` : undefined} />
        <Stat label="Rating" value={r.count ? `${r.overall.toFixed(1)}★` : "—"} hint={`${r.count} reviews`} />
      </div>

      <section className="card overflow-x-auto">
        <div className="flex items-center justify-between p-4 pb-0"><h2 className="h2">Verification</h2><Link href="/admin/verifications" className="link text-sm">Verification queue →</Link></div>
        <table className="table mt-3">
          <thead><tr><th>Document</th><th>Reference</th><th>Expires</th><th>Status</th><th>Submitted</th></tr></thead>
          <tbody>
            {t.verifications.map((v) => (
              <tr key={v.id}>
                <td><span className="capitalize">{v.kind}</span> · {v.label}</td><td className="text-xs">{v.reference ?? "—"}</td>
                <td className={isExpired(v) ? "font-semibold text-red-700" : ""}>{v.expiresAt ? date(v.expiresAt) : "—"}</td>
                <td><Badge color={v.status === "approved" ? "green" : v.status === "pending" ? "amber" : v.status === "rejected" ? "red" : "gray"}>{v.status}</Badge>{v.note && <div className="muted text-xs">{v.note}</div>}</td>
                <td>{v.submittedAt ? ago(v.submittedAt) : "—"}</td>
              </tr>
            ))}
            {t.verifications.length === 0 && <tr><td colSpan={5} className="text-center text-slate-500">Nothing submitted.</td></tr>}
          </tbody>
        </table>
      </section>

      <section className="card overflow-x-auto">
        <h2 className="h2 p-4 pb-0">Unlock payments ({t.unlocks.length})</h2>
        <table className="table mt-3">
          <thead><tr><th>Job</th><th>Amount</th><th>Status</th><th>Provider / ref</th><th>When</th><th></th></tr></thead>
          <tbody>
            {t.unlocks.map((x) => (
              <tr key={x.id}>
                <td><Link href={`/admin/jobs/${x.job.id}`} className="link">{x.job.title}</Link></td>
                <td>{pounds(x.amountPence)}</td>
                <td>
                  <Badge color={x.status === "paid" ? "green" : x.status === "refunded" ? "blue" : x.status === "pending" ? "amber" : "gray"}>{x.status}</Badge>
                  {x.refundReason && <div className="muted text-xs">{x.refundReason}</div>}
                  {x.refundError && <div className="text-xs text-red-700">Refund failed: {x.refundError}</div>}
                </td>
                <td className="text-xs">{x.provider}{x.paymentRef ? ` · ${x.paymentRef}` : ""}</td>
                <td className="whitespace-nowrap">{ago(x.paidAt ?? x.createdAt)}</td>
                <td>{(x.status === "paid" || (x.status === "refunded" && x.refundError)) && (
                  <form action={adminRefundUnlock} className="flex gap-1"><Back to={back} /><input type="hidden" name="unlockId" value={x.id} />
                    <input name="reason" required placeholder="Reason" className="input w-32" /><button className="btn-ghost btn-sm">{x.status === "paid" ? "Refund" : "Retry refund"}</button></form>
                )}</td>
              </tr>
            ))}
            {t.unlocks.length === 0 && <tr><td colSpan={6} className="text-center text-slate-500">No unlocks yet.</td></tr>}
          </tbody>
        </table>
      </section>

      <section className="card overflow-x-auto">
        <h2 className="h2 p-4 pb-0">Quotes ({t.quotes.length})</h2>
        <table className="table mt-3">
          <thead><tr><th>Job</th><th>Price</th><th>Duration</th><th>Quote</th><th>Job status</th><th>Sent</th></tr></thead>
          <tbody>
            {t.quotes.map((q) => (
              <tr key={q.id}>
                <td><Link href={`/admin/jobs/${q.job.id}`} className="link">{q.job.title}</Link></td>
                <td className="whitespace-nowrap">{priceRange(q.priceLow, q.priceHigh)}</td><td>{q.durationDays}d</td>
                <td><QuoteStatusBadge status={q.status} /></td><td><JobStatusBadge status={q.job.status} awaiting={q.job.tradeCompletedAt} /></td>
                <td className="whitespace-nowrap">{ago(q.createdAt)}</td>
              </tr>
            ))}
            {t.quotes.length === 0 && <tr><td colSpan={6} className="text-center text-slate-500">No quotes yet.</td></tr>}
          </tbody>
        </table>
      </section>

      <section className="card p-4">
        <div className="flex items-center justify-between"><h2 className="h2">Reviews ({t.reviews.length})</h2><Link href="/admin/reviews" className="link text-sm">Review moderation →</Link></div>
        <ul className="mt-3 space-y-3 text-sm">
          {t.reviews.map((rv) => (
            <li key={rv.id} className="border-t border-slate-100 pt-3 first:border-0 first:pt-0">
              <div className="flex justify-between gap-2"><span><Link href={`/admin/homeowners/${rv.homeowner.id}`} className="link">{rv.homeowner.name}</Link> <span className="muted">· {rv.job.title} · {ago(rv.createdAt)}</span></span><Stars value={reviewScore(rv)} /></div>
              <p className="mt-1 text-slate-700">{rv.comment}</p>
              {rv.reply && <p className="muted mt-1">Reply: {rv.reply}</p>}
              {rv.hidden && <Badge color="red">Hidden</Badge>}
            </li>
          ))}
          {t.reviews.length === 0 && <li className="muted">No reviews yet.</li>}
        </ul>
      </section>
    </div>
  );
}
