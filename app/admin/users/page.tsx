import { requireUser } from "@/lib/session";
import { redirect } from "next/navigation";

// The combined list was split into /admin/homeowners and /admin/trades.
export default async function AdminUsers({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireUser("admin"); // checked here, not only in the layout: layouts don't re-run on client navigation
  const sp = await searchParams;
  redirect(sp.role === "trade" ? "/admin/trades" : "/admin/homeowners");
}
