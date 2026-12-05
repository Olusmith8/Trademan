import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import SideNav from "@/components/SideNav";
import LiveRefresh from "@/components/LiveRefresh";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  await requireUser("admin", "/admin");
  const [pendingV, flagged, disputes] = await Promise.all([
    prisma.verification.count({ where: { status: "pending" } }),
    prisma.message.count({ where: { flagged: true, reviewed: false } }),
    prisma.dispute.count({ where: { status: "open" } }),
  ]);
  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-6 px-4 py-8 md:flex-row">
      <LiveRefresh topics={["admin"]} intervalMs={10000} />
      <SideNav title="Admin" items={[
        { href: "/admin", label: "Overview" },
        { href: "/admin/jobs", label: "Jobs" },
        { href: "/admin/homeowners", label: "Homeowners" },
        { href: "/admin/trades", label: "Trades" },
        { href: "/admin/verifications", label: "Verifications", count: pendingV },
        { href: "/admin/messages", label: "Flagged messages", count: flagged },
        { href: "/admin/disputes", label: "Disputes", count: disputes },
        { href: "/admin/reviews", label: "Reviews" },
        { href: "/admin/audit", label: "Audit log" },
        { href: "/admin/security", label: "Your security" },
      ]} />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
