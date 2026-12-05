import Link from "next/link";
import Image from "next/image";
import { currentUser, homeFor } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { logout } from "@/app/actions";
import LiveRefresh from "@/components/LiveRefresh";

export function Logo() {
  return (
    <Link href="/" className="flex shrink-0 items-center" aria-label="TrademanConnect home">
      {/* Full logo from sm up; the house mark alone on small phones where the header is tight. */}
      <Image src="/logo-mark.png" alt="TrademanConnect" width={40} height={40} priority className="h-10 w-10 sm:hidden" />
      <Image src="/logo.png" alt="TrademanConnect" width={203} height={40} priority className="hidden h-9 w-auto sm:block md:h-10" />
    </Link>
  );
}

export default async function Header() {
  const user = await currentUser();
  const unread = user ? await prisma.notification.count({ where: { userId: user.id, read: false } }) : 0;
  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/90 backdrop-blur">
      {user && <LiveRefresh topics={["me"]} intervalMs={10000} />}
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-2 px-3 sm:gap-4 sm:px-4">
        <Logo />
        <nav className="flex items-center gap-0.5 whitespace-nowrap text-sm font-medium text-slate-600 sm:gap-3">
          {(!user || user.role === "homeowner") && <>
            <Link href="/search" className="hidden rounded px-2 py-1 hover:text-brand-700 sm:block">Find a trade</Link>
            <Link href="/post-job" className="btn-primary btn-sm whitespace-nowrap">Post a job</Link>
          </>}
          {!user && <>
            <Link href="/for-trades" className="hidden rounded px-2 py-1 hover:text-brand-700 md:block">For tradespeople</Link>
            <Link href="/login" className="rounded px-2 py-1 hover:text-brand-700">Log in</Link>
          </>}
          {user && <>
            <Link href={homeFor(user.role)} className="rounded px-1.5 py-1 hover:text-brand-700 sm:px-2">{user.role === "admin" ? "Admin" : "Dashboard"}</Link>
            {user.role !== "admin" && <Link href="/messages" className="rounded px-1.5 py-1 hover:text-brand-700 sm:px-2">Messages</Link>}
            {user.role !== "admin" && <Link href={user.role === "trade" ? "/pro/profile" : "/account/profile"} className="hidden rounded px-2 py-1 hover:text-brand-700 sm:block">Profile</Link>}
            <Link href="/notifications" className="relative rounded px-1.5 py-1 hover:text-brand-700 sm:px-2" aria-label="Notifications">
              🔔{unread > 0 && <span className="absolute -right-1 -top-1 grid h-4 min-w-4 place-items-center rounded-full bg-accent-500 px-1 text-[10px] font-bold text-white">{unread}</span>}
            </Link>
            <form action={logout}>
              <button className="flex items-center rounded px-1.5 py-1 text-slate-500 hover:text-red-600 sm:px-2" aria-label="Log out" title="Log out">
                {/* Icon on phones where the header is tight; text from sm up. */}
                <svg className="h-5 w-5 sm:hidden" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><path d="M16 17l5-5-5-5" /><path d="M21 12H9" /></svg>
                <span className="hidden sm:inline">Log out</span>
              </button>
            </form>
          </>}
        </nav>
      </div>
    </header>
  );
}
