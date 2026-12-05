import { requireUser } from "@/lib/session";
import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { CATEGORIES, MAX_UNLOCKS_PER_JOB, categoryName } from "@/lib/catalog";
import { JobStatusBadge, date } from "@/components/ui";
import type { JobStatus } from "@/lib/types";

export const metadata = { title: "Admin · Jobs" };
const STATUSES: JobStatus[] = ["open", "shortlisting", "hired", "completed", "cancelled", "removed"];
const PAGE = 50;

export default async function AdminJobs({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireUser("admin"); // checked here, not only in the layout: layouts don't re-run on client navigation
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const where: Prisma.JobWhereInput = {};
  if (sp.status && STATUSES.includes(sp.status as JobStatus)) where.status = sp.status as JobStatus;
  if (sp.category) where.category = sp.category;
  if (sp.q) where.OR = [
    { title: { contains: sp.q, mode: "insensitive" } }, { description: { contains: sp.q, mode: "insensitive" } },
    { postcode: { contains: sp.q, mode: "insensitive" } }, { id: sp.q }, { homeowner: { name: { contains: sp.q, mode: "insensitive" } } },
  ];
  const [total, jobs] = await Promise.all([
    prisma.job.count({ where }),
    prisma.job.findMany({
      where, orderBy: { createdAt: "desc" }, skip: (page - 1) * PAGE, take: PAGE,
      include: {
        homeowner: { select: { name: true } },
        quotes: { where: { status: { not: "withdrawn" } }, select: { status: true } },
        unlocks: { where: { status: { in: ["paid", "refunded"] } }, select: { status: true } },
        disputes: { where: { status: "open" }, select: { id: true } },
        _count: { select: { threads: { where: { messages: { some: { flagged: true, reviewed: false } } } } } },
      },
    }),
  ]);
  const qs = (p: number) => "?" + new URLSearchParams({ ...(sp as Record<string, string>), page: String(p) }).toString();
  return (
    <div>
      <h1 className="h1">All jobs <span className="muted font-normal">({total})</span></h1>
      <form className="card mt-4 flex flex-wrap gap-2 p-3">
        <input name="q" defaultValue={sp.q} placeholder="Search title, postcode, homeowner, ID…" className="input max-w-xs" />
        <select name="status" defaultValue={sp.status ?? ""} className="input w-auto"><option value="">All statuses</option>{STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}</select>
        <select name="category" defaultValue={sp.category ?? ""} className="input w-auto"><option value="">All trades</option>{CATEGORIES.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}</select>
        <button className="btn-brand">Filter</button>
      </form>
      <div className="card mt-4 overflow-x-auto">
        <table className="table">
          <thead><tr><th>Job</th><th>Homeowner</th><th>Trade</th><th>Unlocked / quotes</th><th>Status</th><th>Posted</th></tr></thead>
          <tbody>
            {jobs.map((j) => (
              <tr key={j.id}>
                <td><Link href={`/admin/jobs/${j.id}`} className="link">{j.title}</Link><div className="muted text-xs">{j.id} · {j.postcode}{j._count.threads > 0 && " · ⚑ flagged chat"}{j.disputes.length > 0 && " · ⚠ dispute"}</div></td>
                <td>{j.homeowner.name}</td>
                <td>{categoryName(j.category)}</td>
                <td>{j.unlocks.length}/{MAX_UNLOCKS_PER_JOB} <span className="muted text-xs">({j.quotes.length} quotes{j.unlocks.some((u) => u.status === "refunded") ? ", refunds" : ""})</span></td>
                <td><JobStatusBadge status={j.status} awaiting={j.tradeCompletedAt} /></td>
                <td className="whitespace-nowrap">{date(j.createdAt)}</td>
              </tr>
            ))}
            {jobs.length === 0 && <tr><td colSpan={6} className="py-6 text-center text-slate-500">No jobs match.</td></tr>}
          </tbody>
        </table>
      </div>
      {total > PAGE && (
        <div className="mt-3 flex justify-between text-sm">
          {page > 1 ? <Link href={qs(page - 1)} className="link">← Previous</Link> : <span />}
          {page * PAGE < total && <Link href={qs(page + 1)} className="link">Next →</Link>}
        </div>
      )}
    </div>
  );
}
