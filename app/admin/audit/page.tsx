import { requireUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { ago } from "@/components/ui";

export const metadata = { title: "Admin · Audit log" };

export default async function AdminAudit() {
  await requireUser("admin"); // checked here, not only in the layout: layouts don't re-run on client navigation
  const events = await prisma.auditEvent.findMany({ orderBy: { createdAt: "desc" }, take: 200, include: { actor: { select: { name: true } } } });
  return (
    <div>
      <h1 className="h1">Audit log</h1>
      <div className="card mt-4 overflow-x-auto">
        <table className="table">
          <thead><tr><th>When</th><th>Actor</th><th>Action</th><th>Target</th><th>Detail</th></tr></thead>
          <tbody>{events.map((e) => <tr key={e.id}><td className="whitespace-nowrap">{ago(e.createdAt)}</td><td>{e.actor.name}</td><td><code className="text-xs">{e.action}</code></td><td className="text-xs">{e.target}</td><td>{e.detail}</td></tr>)}</tbody>
        </table>
      </div>
    </div>
  );
}
