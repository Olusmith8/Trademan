import Link from "next/link";
import type { UserStatus } from "@/lib/types";
import { Back, Badge } from "@/components/ui";
import { adminSetUserStatus } from "@/app/actions";

export const StatusBadge = ({ status }: { status: UserStatus }) =>
  status === "suspended" ? <Badge color="red">Suspended</Badge> : <Badge color="green">Active</Badge>;

/** Suspend / reactivate with a logged reason. */
export function UserStatusForm({ userId, status, back }: { userId: string; status: UserStatus; back: string }) {
  const suspend = status === "active";
  return (
    <form action={adminSetUserStatus} className="flex flex-wrap gap-2">
      <Back to={back} /><input type="hidden" name="userId" value={userId} />
      <input type="hidden" name="status" value={suspend ? "suspended" : "active"} />
      <input name="reason" required placeholder="Reason (logged)" className="input w-56" />
      <button className={suspend ? "btn-danger btn-sm" : "btn-ghost btn-sm"}>{suspend ? "Suspend" : "Reactivate"}</button>
    </form>
  );
}

/** Tabs that switch between the two people lists. */
export function PeopleTabs({ active, counts }: { active: "homeowners" | "trades"; counts: { homeowners: number; trades: number } }) {
  const tab = (key: "homeowners" | "trades", label: string) => (
    <Link href={`/admin/${key}`} className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${active === key ? "bg-brand-700 text-white" : "text-slate-600 hover:bg-slate-100"}`}>
      {label} <span className={active === key ? "text-brand-100" : "text-slate-400"}>{counts[key]}</span>
    </Link>
  );
  return <div className="mt-3 inline-flex gap-1 rounded-xl border border-slate-200 bg-white p-1">{tab("homeowners", "Homeowners")}{tab("trades", "Trades")}</div>;
}

export const peopleCounts = async (prisma: typeof import("@/lib/prisma").prisma) => {
  const [homeowners, trades] = await Promise.all([prisma.user.count({ where: { role: "homeowner" } }), prisma.user.count({ where: { role: "trade" } })]);
  return { homeowners, trades };
};

export const pounds = (pence: number) => "£" + (pence / 100).toFixed(2);
