import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { Empty, ago } from "@/components/ui";

export const metadata = { title: "Notifications" };

export default async function Notifications() {
  const user = await requireUser(undefined, "/notifications");
  const items = await prisma.notification.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 50 });
  // Mark as read after fetching so this render still highlights what was new.
  await prisma.notification.updateMany({ where: { userId: user.id, read: false }, data: { read: true } });
  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <h1 className="h1">Notifications</h1>
      <div className="mt-4 space-y-2">
        {items.length === 0 && <Empty title="You're all caught up" />}
        {items.map((n) => (
          <Link key={n.id} href={n.href} className={`card flex items-center justify-between gap-3 p-4 hover:ring-brand-300 ${n.read ? "" : "border-l-4 border-accent-500"}`}>
            <span className="text-sm">{n.text}</span><span className="muted shrink-0 text-xs">{ago(n.createdAt)}</span>
          </Link>
        ))}
      </div>
    </div>
  );
}
