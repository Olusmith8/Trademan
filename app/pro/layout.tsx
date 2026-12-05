import { requireUser } from "@/lib/session";
import { openLeadCount } from "@/lib/queries";
import SideNav from "@/components/SideNav";

export default async function ProLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser("trade", "/pro");
  const fresh = await openLeadCount(user.id);
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-8 md:flex-row">
      <SideNav title="Trade portal" items={[
        { href: "/pro", label: "Dashboard" },
        { href: "/pro/leads", label: "Find leads", count: fresh },
        { href: "/pro/jobs", label: "My quotes & jobs" },
        { href: "/messages", label: "Messages" },
        { href: "/pro/reviews", label: "Reviews" },
        { href: "/pro/profile", label: "Profile & verification" },
        { href: "/pro/payments", label: "Payments" },
        { href: `/trades/${user.id}`, label: "View public profile ↗" },
      ]} />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
