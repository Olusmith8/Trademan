import { requireUser } from "@/lib/session";
import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { CATEGORIES, categoryName } from "@/lib/catalog";
import { badges, ratingSummary } from "@/lib/queries";
import { Badge, date } from "@/components/ui";
import { PeopleTabs, StatusBadge, peopleCounts, pounds } from "../_components/people";

export const metadata = { title: "Admin · Trades" };

export default async function AdminTrades({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireUser("admin"); // checked here, not only in the layout: layouts don't re-run on client navigation
  const sp = await searchParams;
  const where: Prisma.UserWhereInput = { role: "trade" };
  if (sp.status === "active" || sp.status === "suspended") where.status = sp.status;
  if (sp.trade) where.trade = { trades: { has: sp.trade } };
  if (sp.q) where.OR = [
    { name: { contains: sp.q, mode: "insensitive" } }, { email: { contains: sp.q, mode: "insensitive" } },
    { phone: { contains: sp.q } }, { trade: { memberId: { contains: sp.q.trim().replace(/^(?:tmc)?[\s-]?(?=\d{6,}$)/i, ""), mode: "insensitive" } } }, { trade: { businessName: { contains: sp.q, mode: "insensitive" } } }, { trade: { postcode: { contains: sp.q, mode: "insensitive" } } },
  ];
  const [users, counts, unlockAgg, hireAgg] = await Promise.all([
    prisma.user.findMany({
      where, orderBy: { createdAt: "desc" }, take: 300,
      include: { trade: { include: { verifications: true, reviews: { where: { hidden: false } }, _count: { select: { quotes: true } } } } },
    }),
    peopleCounts(prisma),
    prisma.unlock.groupBy({ by: ["tradeId", "status"], where: { status: { in: ["paid", "refunded"] } }, _count: { _all: true }, _sum: { amountPence: true } }),
    prisma.quote.groupBy({ by: ["tradeId"], where: { status: "hired" }, _count: { _all: true } }),
  ]);
  const hires = new Map(hireAgg.map((g) => [g.tradeId, g._count._all]));
  const unlocks = new Map<string, { paid: number; refunded: number; netPence: number }>();
  for (const g of unlockAgg) {
    const e = unlocks.get(g.tradeId) ?? { paid: 0, refunded: 0, netPence: 0 };
    if (g.status === "paid") { e.paid += g._count._all; e.netPence += g._sum.amountPence ?? 0; } else e.refunded += g._count._all;
    unlocks.set(g.tradeId, e);
  }

  const rows = users.filter((u) => u.trade).map((u) => {
    const t = u.trade!;
    const b = badges(t.verifications);
    const pending = t.verifications.some((v) => v.status === "pending");
    return { u, t, b, pending, r: ratingSummary(t.reviews), un: unlocks.get(u.id) ?? { paid: 0, refunded: 0, netPence: 0 }, hires: hires.get(u.id) ?? 0 };
  }).filter(({ b, pending }) =>
    sp.verification === "verified" ? b.verified :
    sp.verification === "unverified" ? !b.verified :
    sp.verification === "pending" ? pending :
    sp.verification === "expired" ? b.insuranceExpired : true);

  return (
    <div>
      <h1 className="h1">People</h1>
      <PeopleTabs active="trades" counts={counts} />
      <form className="card mt-4 flex flex-wrap gap-2 p-3">
        <input name="q" defaultValue={sp.q} placeholder="Member ID, business, name, email or postcode" className="input max-w-xs" />
        <select name="trade" defaultValue={sp.trade ?? ""} className="input w-auto"><option value="">All trades</option>{CATEGORIES.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}</select>
        <select name="verification" defaultValue={sp.verification ?? ""} className="input w-auto">
          <option value="">Any verification</option><option value="verified">Verified</option><option value="unverified">Not verified</option>
          <option value="pending">Documents awaiting review</option><option value="expired">Insurance expired</option>
        </select>
        <select name="status" defaultValue={sp.status ?? ""} className="input w-auto"><option value="">Any status</option><option value="active">Active</option><option value="suspended">Suspended</option></select>
        <button className="btn-brand">Filter</button>
      </form>
      <div className="card mt-4 overflow-x-auto">
        <table className="table">
          <thead><tr><th>Member ID</th><th>Business</th><th>Trades</th><th>Area</th><th>Verification</th><th>Unlocks</th><th>Quotes</th><th>Hires</th><th>Rating</th><th>Joined</th><th>Status</th></tr></thead>
          <tbody>
            {rows.map(({ u, t, b, pending, r, un, hires }) => (
              <tr key={u.id}>
                <td className="whitespace-nowrap font-mono text-xs">{t.memberId}</td>
                <td><Link href={`/admin/trades/${u.id}`} className="link">{t.businessName}</Link><div className="muted text-xs">{u.name} · {u.email}</div></td>
                <td className="text-xs">{t.trades.map(categoryName).join(", ")}</td>
                <td className="whitespace-nowrap">{t.postcode} · {t.radiusMiles} mi</td>
                <td><div className="flex flex-wrap gap-1">
                  {b.verified ? <Badge color="green">Verified</Badge> : <Badge color="gray">Not verified</Badge>}
                  {b.insuranceExpired && <Badge color="red">Insurance expired</Badge>}
                  {pending && <Badge color="amber">Pending review</Badge>}
                </div></td>
                <td className="whitespace-nowrap">{un.paid} · {pounds(un.netPence)}{un.refunded > 0 && <div className="muted text-xs">{un.refunded} refunded</div>}</td>
                <td>{t._count.quotes}</td><td>{hires}</td>
                <td className="whitespace-nowrap">{r.count ? `${r.overall.toFixed(1)}★ (${r.count})` : "—"}</td>
                <td className="whitespace-nowrap">{date(u.createdAt)}</td>
                <td><StatusBadge status={u.status} /></td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={11} className="text-center text-slate-500">No trades match.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
