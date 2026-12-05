import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { leadsForTrade } from "@/lib/queries";
import { BUDGETS, MAX_UNLOCKS_PER_JOB, TIMINGS, categoryIcon, categoryName, label, skillLabel, unlockPriceLabel } from "@/lib/catalog";
import { Badge, Empty, QuoteStatusBadge, ago } from "@/components/ui";

export const metadata = { title: "Leads" };

export default async function Leads({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const user = await requireUser("trade", "/pro/leads");
  const t = await prisma.tradeProfile.findUniqueOrThrow({ where: { userId: user.id } });
  const show = (await searchParams).show ?? "new";
  let leads = await leadsForTrade(user.id);
  if (show === "new") leads = leads.filter((l) => !l.mine);
  return (
    <div>
      <h1 className="h1">Leads</h1>
      <p className="muted">{t.trades.map(categoryName).join(", ")} within {t.radiusMiles} miles of {t.postcode.split(" ")[0]}. Unlock a lead for a flat {unlockPriceLabel} to get the homeowner&apos;s details and quote. Only {MAX_UNLOCKS_PER_JOB} trades can unlock each job.</p>
      {t.skills.length === 0
        ? <p className="mt-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-800 ring-1 ring-amber-200">Add your specialist skills on <Link href="/pro/profile#skills" className="underline">your profile</Link>. Jobs that need them come to you first, before the rest of your trade.</p>
        : <p className="muted mt-1 text-sm">Jobs that match your skills are listed first.</p>}
      <div className="mt-4 flex gap-2 text-sm">
        <Link href="/pro/leads" className={show === "new" ? "btn-brand btn-sm" : "btn-ghost btn-sm"}>Available</Link>
        <Link href="/pro/leads?show=all" className={show === "all" ? "btn-brand btn-sm" : "btn-ghost btn-sm"}>Including mine</Link>
      </div>
      <div className="mt-4 space-y-3">
        {leads.length === 0 && <Empty title="No leads available right now" action={{ href: "/pro/profile", label: "Adjust trades & radius" }} />}
        {leads.map(({ job, distance, unlockCount, mine, skillMatch }) => (
          <Link key={job.id} href={`/pro/leads/${job.id}`} className="card block p-5 hover:ring-brand-300">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2"><span className="text-xl">{categoryIcon(job.category)}</span><span className="font-semibold">{job.title}</span></div>
              {mine ? (mine.quote ? <QuoteStatusBadge status={mine.quote.status} /> : <Badge color={mine.status === "paid" ? "purple" : "gray"}>{mine.status === "paid" ? "Unlocked — send a quote" : "Refunded"}</Badge>) : <Badge color="green">{MAX_UNLOCKS_PER_JOB - unlockCount} of {MAX_UNLOCKS_PER_JOB} unlocks left</Badge>}
            </div>
            {job.skill && <p className="mt-1 flex flex-wrap items-center gap-2 text-sm"><span className="text-slate-700">{skillLabel(job.skill)}</span>{skillMatch && <Badge color="green">✓ Matches your skills</Badge>}</p>}
            <p className="mt-2 line-clamp-2 text-sm text-slate-600">{job.description}</p>
            <div className="muted mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs">
              <span>📍 {job.postcode.split(" ")[0]} · {distance} mi</span><span>💷 {label(BUDGETS, job.budget)}</span><span>⏱ {label(TIMINGS, job.timing)}</span>{job._count.photos > 0 && <span>📷 {job._count.photos} photo{job._count.photos === 1 ? "" : "s"}</span>}
              <span>🔓 {unlockPriceLabel} to unlock</span><span>{ago(job.createdAt)}</span>
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}
