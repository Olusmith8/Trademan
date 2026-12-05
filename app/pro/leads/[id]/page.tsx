import Link from "next/link";
import WhatsAppButton, { tradeIntro } from "@/components/WhatsAppButton";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { confirmCheckout, consumedUnlocksWhere } from "@/lib/domain";
import { paymentsLive } from "@/lib/payments";
import { distanceMiles, outwardCode } from "@/lib/postcodes";
import { BUDGETS, MAX_UNLOCKS_PER_JOB, PROPERTY_TYPES, STALE_UNLOCK_DAYS, TIMINGS, categoryName, label, leadIsAvailable, skillLabel, unlockPriceLabel } from "@/lib/catalog";
import { JobPhotos } from "@/components/JobPhotos";
import { jobPhotos } from "@/lib/queries";
import { Back, Badge, QuoteStatusBadge, ago, date, priceRange } from "@/components/ui";
import { submitQuote, tradeCompleteJob, unlockLead, withdrawQuote } from "@/app/actions";

export default async function Lead({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ checkout?: string }> }) {
  const { id } = await params;
  const { checkout } = await searchParams;
  const user = await requireUser("trade", `/pro/leads/${id}`);
  // Returning from Stripe Checkout: verify the session server-side (the webhook does the same, idempotently).
  const justPaid = checkout ? await confirmCheckout(user.id, checkout) : false;

  const [job, t, myUnlock, consumed] = await Promise.all([
    prisma.job.findUnique({
      where: { id },
      include: { homeowner: true, quotes: { where: { tradeId: user.id, status: { not: "withdrawn" } } }, threads: { where: { tradeId: user.id }, select: { id: true } } },
    }),
    prisma.tradeProfile.findUniqueOrThrow({ where: { userId: user.id } }),
    prisma.unlock.findUnique({ where: { jobId_tradeId: { jobId: id, tradeId: user.id } } }),
    prisma.unlock.count({ where: { ...consumedUnlocksWhere(id), tradeId: { not: user.id } } }),
  ]);
  if (!job || job.status === "removed") notFound();
  const { homeowner } = job;
  const mine = job.quotes[0];
  const unlocked = myUnlock?.status === "paid";
  const involved = unlocked || myUnlock?.status === "refunded" || !!mine;
  if (!involved && (!homeowner.emailVerifiedAt || homeowner.status !== "active")) notFound(); // jobs from unconfirmed or suspended homeowners aren't shown to trades
  const open = ["open", "shortlisting"].includes(job.status);
  // Fully-unlocked jobs vanish for everyone who didn't unlock them.
  const skillMatch = !!job.skill && t.skills.includes(job.skill);
  // Skill-first window: only trades with the job's skill see it for now (see notifyMatchingTrades).
  if (!involved && !skillMatch && job.skillOnlyUntil && job.skillOnlyUntil.getTime() > Date.now()) {
    return <div className="card p-10 text-center"><p className="font-semibold">This lead is with specialists for now</p><p className="muted mt-1">The homeowner asked for {skillLabel(job.skill!).toLowerCase()}, so tradespeople who do that see it first. It opens to every {categoryName(job.category).toLowerCase()} nearby soon. Add the skill to your profile if it&apos;s work you do.</p><Link href="/pro/leads" className="btn-brand mt-4">Back to leads</Link></div>;
  }
  if (!involved && (!open || !leadIsAvailable(consumed))) {
    return <div className="card p-10 text-center"><p className="font-semibold">This lead is no longer available</p><p className="muted mt-1">It has already been unlocked by {MAX_UNLOCKS_PER_JOB} tradespeople.</p><Link href="/pro/leads" className="btn-brand mt-4">Back to leads</Link></div>;
  }
  const thread = job.threads[0];
  const back = `/pro/leads/${id}`;
  const photos = await jobPhotos(id);
  return (
    <div className="space-y-6">
      <Link href="/pro/leads" className="link text-sm">← Leads</Link>
      {justPaid && <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800 ring-1 ring-emerald-200">Payment received — lead unlocked. Send your quote below.</p>}
      {checkout && !justPaid && !unlocked && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800 ring-1 ring-amber-200">We&apos;re waiting for Stripe to confirm your payment. Refresh in a few seconds.</p>}
      <div className="card p-6">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <h1 className="h1">{job.title}</h1>
          {unlocked ? <Badge color="green">🔓 Unlocked</Badge> : <Badge color="green">{MAX_UNLOCKS_PER_JOB - consumed} of {MAX_UNLOCKS_PER_JOB} unlocks left</Badge>}
        </div>
        {job.skill && <p className="mt-1 flex flex-wrap items-center gap-2 text-sm"><span className="font-semibold">{skillLabel(job.skill)}</span>{skillMatch && <Badge color="green">✓ Matches your skills</Badge>}</p>}
        <p className="muted">{categoryName(job.category)} · {unlocked ? job.postcode : outwardCode(job.postcode)} · {distanceMiles(t.postcode, job.postcode)} miles away · posted {ago(job.createdAt)} by {homeowner.name.split(" ")[0]}</p>
        <p className="mt-4 whitespace-pre-line text-slate-700">{job.description}</p>
        {photos.length > 0 && <div className="mt-5"><JobPhotos photos={photos} view={unlocked ? "trade-unlocked" : "trade"} /></div>}
        <dl className="mt-5 grid grid-cols-2 gap-3 rounded-lg bg-slate-50 p-4 text-sm md:grid-cols-3">
          <div><dt className="muted">Budget</dt><dd className="font-semibold">{label(BUDGETS, job.budget)}</dd></div>
          <div><dt className="muted">Timing</dt><dd className="font-semibold">{label(TIMINGS, job.timing)}</dd></div>
          <div><dt className="muted">Property</dt><dd className="font-semibold">{label(PROPERTY_TYPES, job.propertyType)}</dd></div>
        </dl>
        {unlocked && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">
            <span>🔓 Contact: {homeowner.name} · 📞 {homeowner.phone ? <a href={`tel:${homeowner.phone.replace(/\s/g, "")}`} className="underline">{homeowner.phone}</a> : "not provided"} · ✉️ <a href={`mailto:${homeowner.email}`} className="underline">{homeowner.email}</a> · {job.postcode}</span>
            <WhatsAppButton to={homeowner} label={homeowner.name.split(" ")[0]} text={tradeIntro(homeowner.name, { name: user.name, businessName: t.businessName }, job.title)} size="sm" />
          </div>
        )}
        {myUnlock?.status === "refunded" && <p className="mt-4 rounded-lg bg-slate-100 p-3 text-sm text-slate-700">Your {unlockPriceLabel} unlock was refunded: {myUnlock.refundReason}</p>}
      </div>

      {!involved && open && (
        <form action={unlockLead} className="card flex flex-col items-start gap-4 border-l-4 border-accent-500 p-6 md:flex-row md:items-center">
          <input type="hidden" name="jobId" value={id} />
          <div className="flex-1">
            <h2 className="h2">Unlock this lead for {unlockPriceLabel}</h2>
            <p className="muted">Get the homeowner&apos;s name, phone, email and full postcode, and send your quote. Only {MAX_UNLOCKS_PER_JOB} trades can unlock this job. Refunded automatically if the homeowner cancels or doesn&apos;t reply or decide within {STALE_UNLOCK_DAYS} days.</p>
            {!paymentsLive() && <p className="mt-1 text-xs font-semibold text-amber-700">Demo mode: no card will be charged.</p>}
          </div>
          <button className="btn-primary px-6 py-3 text-base" disabled={!t.trades.includes(job.category)}>Unlock for {unlockPriceLabel}</button>
        </form>
      )}

      {mine && (
        <div className="card p-6">
          <div className="flex items-center justify-between"><h2 className="h2">Your quote</h2><QuoteStatusBadge status={mine.status} /></div>
          <p className="mt-2 text-lg font-bold">{priceRange(mine.priceLow, mine.priceHigh)} · {mine.durationDays} days · start {date(mine.earliestStart)}</p>
          <p className="mt-2 text-sm text-slate-700">{mine.message}</p>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            {mine.status === "hired" && job.status === "hired" && job.tradeCompletedAt && <span className="self-center text-sm font-semibold text-amber-700">Marked complete {ago(job.tradeCompletedAt)} · waiting for the homeowner to confirm</span>}
            {mine.status === "hired" && job.status === "hired" && !job.tradeCompletedAt && <form action={tradeCompleteJob}><Back to={back} /><input type="hidden" name="jobId" value={id} /><button className="btn-brand btn-sm">✔ Mark job complete</button></form>}
            {thread && <Link href={`/messages/${thread.id}`} className={mine.status === "hired" && job.status === "hired" && !job.tradeCompletedAt ? "btn-ghost btn-sm" : "btn-brand btn-sm"}>Open conversation</Link>}
            {mine.status === "submitted" && <form action={withdrawQuote}><Back to={back} /><input type="hidden" name="quoteId" value={mine.id} /><button className="btn-danger btn-sm">Withdraw</button></form>}
          </div>
          {mine.status === "submitted" && <p className="muted mt-2">You can mark the job complete once {job.homeowner.name.split(" ")[0]} accepts your quote. Ask them to click <b>Accept &amp; hire</b> on their job page.</p>}
        </div>
      )}

      {unlocked && !mine && open && (
        <form action={submitQuote} className="card space-y-4 p-6">
          <Back to={back} /><input type="hidden" name="jobId" value={id} />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="h2">Send your quote</h2>
            {thread && <Link href={`/messages/${thread.id}`} className="link text-sm">Message the homeowner first</Link>}
          </div>
          <div className="grid gap-4 sm:grid-cols-4">
            <div><label className="label">Price from (£)</label><input name="priceLow" type="number" min={1} required className="input" /></div>
            <div><label className="label">Price to (£)</label><input name="priceHigh" type="number" min={1} required className="input" /></div>
            <div><label className="label">Duration (days)</label><input name="durationDays" type="number" min={1} defaultValue={1} required className="input" /></div>
            <div><label className="label">Earliest start</label><input name="earliestStart" type="date" required min={new Date().toISOString().slice(0, 10)} className="input" /></div>
          </div>
          <div><label className="label">Message to homeowner</label><textarea name="message" rows={4} required minLength={20} className="input" placeholder="What's included, materials, guarantees, any questions about the job…" /></div>
          <button className="btn-primary">Send quote</button>
        </form>
      )}
    </div>
  );
}
