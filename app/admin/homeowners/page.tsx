import { requireUser } from "@/lib/session";
import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { date } from "@/components/ui";
import { PeopleTabs, StatusBadge, peopleCounts } from "../_components/people";

export const metadata = { title: "Admin · Homeowners" };
const ACTIVE = ["open", "shortlisting", "hired"] as const;

export default async function AdminHomeowners({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireUser("admin"); // checked here, not only in the layout: layouts don't re-run on client navigation
  const sp = await searchParams;
  const where: Prisma.UserWhereInput = { role: "homeowner" };
  if (sp.status === "active" || sp.status === "suspended") where.status = sp.status;
  if (sp.q) where.OR = [
    { name: { contains: sp.q, mode: "insensitive" } }, { email: { contains: sp.q, mode: "insensitive" } },
    { postcode: { contains: sp.q, mode: "insensitive" } }, { phone: { contains: sp.q } },
  ];
  const [users, counts] = await Promise.all([
    prisma.user.findMany({
      where, orderBy: { createdAt: "desc" }, take: 300,
      include: { jobs: { select: { status: true } }, _count: { select: { reviewsWritten: true, disputesRaised: true } } },
    }),
    peopleCounts(prisma),
  ]);
  const filtered = sp.activity === "active" ? users.filter((u) => u.jobs.some((j) => (ACTIVE as readonly string[]).includes(j.status))) : users;

  return (
    <div>
      <h1 className="h1">People</h1>
      <PeopleTabs active="homeowners" counts={counts} />
      <form className="card mt-4 flex flex-wrap gap-2 p-3">
        <input name="q" defaultValue={sp.q} placeholder="Name, email, phone or postcode" className="input max-w-xs" />
        <select name="activity" defaultValue={sp.activity ?? ""} className="input w-auto"><option value="">All homeowners</option><option value="active">With live jobs</option></select>
        <select name="status" defaultValue={sp.status ?? ""} className="input w-auto"><option value="">Any status</option><option value="active">Active</option><option value="suspended">Suspended</option></select>
        <button className="btn-brand">Filter</button>
      </form>
      <div className="card mt-4 overflow-x-auto">
        <table className="table">
          <thead><tr><th>Homeowner</th><th>Contact</th><th>Postcode</th><th>Jobs</th><th>Live</th><th>Hired</th><th>Reviews</th><th>Disputes</th><th>Joined</th><th>Status</th></tr></thead>
          <tbody>
            {filtered.map((u) => {
              const live = u.jobs.filter((j) => (ACTIVE as readonly string[]).includes(j.status)).length;
              const hired = u.jobs.filter((j) => j.status === "hired" || j.status === "completed").length;
              return (
                <tr key={u.id}>
                  <td><Link href={`/admin/homeowners/${u.id}`} className="link">{u.name}</Link></td>
                  <td><div>{u.email}</div><div className="muted text-xs">{u.phone ?? "—"}</div></td>
                  <td>{u.postcode}</td>
                  <td>{u.jobs.length}</td><td>{live}</td><td>{hired}</td>
                  <td>{u._count.reviewsWritten}</td>
                  <td>{u._count.disputesRaised ? <span className="font-semibold text-red-700">{u._count.disputesRaised}</span> : 0}</td>
                  <td className="whitespace-nowrap">{date(u.createdAt)}</td>
                  <td><StatusBadge status={u.status} /></td>
                </tr>
              );
            })}
            {filtered.length === 0 && <tr><td colSpan={10} className="text-center text-slate-500">No homeowners match.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
