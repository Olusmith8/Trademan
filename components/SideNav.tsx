import Link from "next/link";

export default function SideNav({ title, items }: { title: string; items: { href: string; label: string; count?: number }[] }) {
  return (
    <aside className="md:w-56 md:shrink-0">
      <p className="mb-2 px-3 text-xs font-bold uppercase tracking-wider text-slate-400">{title}</p>
      <nav className="flex gap-1 overflow-x-auto md:flex-col">
        {items.map((i) => (
          <Link key={i.href} href={i.href} className="flex items-center justify-between whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium text-slate-700 hover:bg-white hover:shadow-sm">
            {i.label}{i.count ? <span className="ml-2 rounded-full bg-accent-500 px-1.5 text-xs font-bold text-white">{i.count}</span> : null}
          </Link>
        ))}
      </nav>
    </aside>
  );
}
