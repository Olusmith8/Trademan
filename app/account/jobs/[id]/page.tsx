import Link from "next/link";
import LiveRefresh from "@/components/LiveRefresh";
import WhatsAppButton, { homeownerIntro } from "@/components/WhatsAppButton";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { badges, jobPhotos, ratingSummary, reviewScore, tradeCardInclude } from "@/lib/queries";
import { JobPhotos } from "@/components/JobPhotos";
import { PhotoPicker } from "@/components/PhotoPicker";
import { SubmitButton } from "@/components/SubmitButton";
import { BUDGETS, MAX_UNLOCKS_PER_JOB, PROPERTY_TYPES, TIMINGS, categoryName, skillLabel, label, COMPLETION_CONFIRM_DAYS, MAX_JOB_PHOTOS } from "@/lib/catalog";
import { Back, Badge, JobStatusBadge, QuoteStatusBadge, Stars, VerifiedBadges, ago, date, priceRange } from "@/components/ui";
import { addJobPhotos, removeJobPhoto, cancelJob, completeJob, decline, disputeCompletion, hire, leaveReview, raiseDispute } from "@/app/actions";

export default async function JobPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser("homeowner", `/account/jobs/${id}`);
  const job = await prisma.job.findUnique({
    where: { id },
    include: {
      quotes: { where: { status: { not: "withdrawn" } }, orderBy: { priceLow: "asc" }, include: { trade: { include: tradeCardInclude } } },
      threads: { select: { id: true, tradeId: true } },
      review: true,
      disputes: { orderBy: { createdAt: "desc" }, take: 1 },
      hiredTrade: { include: { trade: true } },
      unlocks: { where: { status: "paid" }, include: { trade: { include: tradeCardInclude } }, orderBy: { paidAt: "asc" } },
    },
  });
  if (!job || job.homeownerId !== user.id) notFound();
  const photos = await jobPhotos(id);
  const back = `/account/jobs/${id}`;
  const { quotes, review } = job;
  const dispute = job.disputes[0];
  const hired = job.hiredTrade?.trade;
  const threadFor = (tradeId: string) => job.threads.find((t) => t.tradeId === tradeId);
  // Trades who paid to unlock but haven't quoted yet.
  const awaitingQuote = job.unlocks.filter((u) => !quotes.some((q) => q.tradeId === u.tradeId));
  const lowest = quotes.length ? Math.min(...quotes.map((q) => q.priceLow)) : 0;
  const steps = ["open", "shortlisting", "hired", "completed"];
  const stepIdx = steps.indexOf(job.status);

  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      {job.status === "completed" && <LiveRefresh topics={[`reviews:job:${id}`]} />}
      <Link href="/account" className="link text-sm">← My jobs</Link>
      <div className="mt-2 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2"><h1 className="h1">{job.title}</h1><JobStatusBadge status={job.status} awaiting={job.tradeCompletedAt} /></div>
          <p className="muted">{categoryName(job.category)}{job.skill ? ` · ${skillLabel(job.skill)}` : ""} · {job.postcode} · {label(BUDGETS, job.budget)} · {label(TIMINGS, job.timing)} · {label(PROPERTY_TYPES, job.propertyType)} · posted {ago(job.createdAt)}</p>
        </div>
        <div className="flex gap-2">
          {["open", "shortlisting"].includes(job.status) && <form action={cancelJob}><Back to={back} /><input type="hidden" name="jobId" value={id} /><button className="btn-danger btn-sm">Cancel job</button></form>}
          {job.status === "hired" && !job.tradeCompletedAt && <form action={completeJob}><Back to={back} /><input type="hidden" name="jobId" value={id} /><button className="btn-primary">✔ Mark job complete</button></form>}
        </div>
      </div>

      {stepIdx >= 0 && (
        <ol className="mt-6 grid grid-cols-4 gap-2 text-xs font-semibold">
          {["Posted", "Trades engaged", "Hired", "Completed"].map((s, i) => (
            <li key={s} className={`rounded-full py-1.5 text-center ${i <= stepIdx ? "bg-brand-700 text-white" : "bg-slate-200 text-slate-500"}`}>{i + 1}. {s}</li>
          ))}
        </ol>
      )}
      {job.status === "removed" && <p className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-800">This job was removed by TrademanConnect: {job.removedReason}</p>}

      {(photos.length > 0 || ["open", "shortlisting"].includes(job.status)) && (
        <section className="card mt-6 p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="h2">Photos</h2>
            <p className="muted text-xs">Location data removed. Trades see contact details and number plates blurred until they unlock your job.</p>
          </div>
          {photos.length === 0 && <p className="muted mt-2 text-sm">No photos yet. Adding a few helps trades quote accurately.</p>}
          <div className="mt-3">
            <JobPhotos photos={photos} view="owner" actions={(p) => (
              <form action={removeJobPhoto}><Back to={back} /><input type="hidden" name="photoId" value={p.id} /><button className="link text-xs text-red-700">Remove</button></form>
            )} />
          </div>
          {["open", "shortlisting"].includes(job.status) && photos.length < MAX_JOB_PHOTOS && (
            <form action={addJobPhotos} className="mt-4 flex flex-wrap items-end gap-3 border-t border-slate-100 pt-4">
              <Back to={back} /><input type="hidden" name="jobId" value={id} />
              <PhotoPicker max={MAX_JOB_PHOTOS - photos.length} />
              <SubmitButton className="btn-brand btn-sm" pending="Checking photos…">Upload photos</SubmitButton>
            </form>
          )}
        </section>
      )}

      <details className="card mt-6 p-5"><summary className="cursor-pointer font-semibold">Job description</summary><p className="mt-3 whitespace-pre-line text-slate-700">{job.description}</p></details>

      {job.status === "hired" && job.tradeCompletedAt && (
        <section className="card mt-6 border-l-4 border-amber-500 p-5">
          <h2 className="h2">{hired?.businessName ?? "Your tradesperson"} says the work is finished</h2>
          <p className="muted mt-1">Marked complete {ago(job.tradeCompletedAt)}. Please check the work. If you do nothing, the job is confirmed automatically on {date(new Date(new Date(job.tradeCompletedAt).getTime() + COMPLETION_CONFIRM_DAYS * 864e5))}.</p>
          <div className="mt-4 flex flex-wrap items-start gap-3">
            <form action={completeJob}><Back to={back} /><input type="hidden" name="jobId" value={id} /><button className="btn-primary">✔ Confirm job complete</button></form>
            <details className="min-w-[18rem] flex-1">
              <summary className="btn-ghost cursor-pointer list-none">Something&apos;s not right</summary>
              <form action={disputeCompletion} className="mt-3 space-y-2">
                <Back to={back} /><input type="hidden" name="jobId" value={id} />
                <textarea name="reason" required minLength={20} rows={3} className="input" placeholder="What isn't finished or needs fixing? Your tradesperson and our team will see this." />
                <button className="btn-danger btn-sm">Dispute completion</button>
              </form>
            </details>
          </div>
        </section>
      )}

      {hired && (
        <div className="card mt-6 flex flex-wrap items-center justify-between gap-4 border-l-4 border-emerald-500 p-5">
          <div><p className="muted">Hired tradesperson</p><Link href={`/trades/${hired.userId}`} className="text-lg font-semibold hover:underline">{hired.businessName}</Link>
            <p className="text-sm">📞 {job.hiredTrade?.phone ?? "—"} · ✉️ {job.hiredTrade?.email}</p></div>
          <div className="flex flex-wrap gap-2">
            {job.hiredTrade && <WhatsAppButton to={job.hiredTrade} label={job.hiredTrade.name.split(" ")[0]} text={homeownerIntro(job.hiredTrade.name, user.name, job.title)} />}
            {threadFor(hired.userId) && <Link href={`/messages/${threadFor(hired.userId)!.id}`} className="btn-ghost">Open chat</Link>}
          </div>
        </div>
      )}

      {["open", "shortlisting"].includes(job.status) && (
        <section className="mt-8">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <h2 className="h2">Compare quotes ({quotes.length}/{MAX_UNLOCKS_PER_JOB})</h2>
            <p className="muted">Up to {MAX_UNLOCKS_PER_JOB} verified trades can take your job. They can see your contact details and you can see theirs. Accept the quote you prefer.</p>
          </div>
          {awaitingQuote.length > 0 && (
            <div className="mt-3 space-y-2">
              {awaitingQuote.map((u) => (
                <div key={u.id} className="card flex flex-wrap items-center justify-between gap-2 p-4 text-sm">
                  <span><Link href={`/trades/${u.tradeId}`} className="font-semibold hover:underline">{u.trade.businessName}</Link> took your job {ago(u.paidAt ?? u.createdAt)} and is preparing a quote · 📞 {u.trade.user.phone ?? "—"}</span>
                  <span className="flex flex-wrap gap-2"><WhatsAppButton to={u.trade.user} label={u.trade.user.name.split(" ")[0]} text={homeownerIntro(u.trade.user.name, user.name, job.title)} size="sm" />
                  {threadFor(u.tradeId) && <Link href={`/messages/${threadFor(u.tradeId)!.id}`} className="btn-ghost btn-sm">Message</Link>}</span>
                </div>
              ))}
            </div>
          )}
          {quotes.length === 0 && awaitingQuote.length === 0 ? (
            <div className="card mt-3 p-8 text-center"><p className="font-semibold">Waiting for quotes</p><p className="muted mt-1">We&apos;ve notified matching tradespeople nearby. Most jobs get their first quote within a few hours.</p></div>
          ) : (
            <div className="mt-3 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {quotes.map((q) => {
                const t = q.trade; const st = ratingSummary(t.reviews); const b = badges(t.verifications);
                const thread = threadFor(q.tradeId);
                return (
                  <div key={q.id} className="card flex flex-col p-5">
                    <div className="flex items-start justify-between gap-2">
                      <Link href={`/trades/${t.userId}`} className="font-semibold hover:underline">{t.businessName}</Link>
                      <QuoteStatusBadge status={q.status} />
                    </div>
                    <div className="mt-1 flex items-center gap-1 text-sm">{st.count ? <><Stars value={st.overall} /> {st.overall.toFixed(1)} ({st.count})</> : <span className="muted">New to TrademanConnect</span>}</div>
                    <div className="mt-2"><VerifiedBadges b={b} /></div>
                    <dl className="mt-4 grid grid-cols-3 gap-2 rounded-lg bg-slate-50 p-3 text-center text-sm">
                      <div><dt className="muted text-xs">Price</dt><dd className="font-bold">{priceRange(q.priceLow, q.priceHigh)}</dd>{q.priceLow === lowest && quotes.length > 1 && <Badge color="green">Lowest</Badge>}</div>
                      <div><dt className="muted text-xs">Duration</dt><dd className="font-bold">{q.durationDays} day{q.durationDays > 1 ? "s" : ""}</dd></div>
                      <div><dt className="muted text-xs">Can start</dt><dd className="font-bold">{date(q.earliestStart)}</dd></div>
                    </dl>
                    <p className="mt-3 flex-1 text-sm text-slate-700">{q.message}</p>
                    <p className="mt-2 text-sm">📞 {t.user.phone ?? "—"} · ✉️ {t.user.email}</p>
                    <div className="mt-4 flex flex-wrap gap-2">
                      {q.status === "submitted" && <form action={hire}><Back to={back} /><input type="hidden" name="quoteId" value={q.id} /><button className="btn-primary btn-sm">Accept & hire</button></form>}
                      <WhatsAppButton to={t.user} label={t.user.name.split(" ")[0]} text={homeownerIntro(t.user.name, user.name, job.title)} size="sm" />
                      {thread && <Link href={`/messages/${thread.id}`} className="btn-ghost btn-sm">Message</Link>}
                      {q.status === "submitted" && <form action={decline}><Back to={back} /><input type="hidden" name="quoteId" value={q.id} /><button className="btn-sm btn text-slate-500 hover:text-red-600">Decline</button></form>}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {job.status === "completed" && !review && (
        <section className="card mt-8 p-6">
          <h2 className="h2">How did {hired?.businessName} do?</h2>
          <form action={leaveReview} className="mt-4 space-y-4">
            <Back to={back} /><input type="hidden" name="jobId" value={id} />
            <div className="grid gap-4 sm:grid-cols-4">
              {["quality", "reliability", "value", "tidiness"].map((k) => (
                <div key={k}><label className="label capitalize">{k}</label>
                  <select name={k} className="input" defaultValue="5" required>{[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{"★".repeat(n)} {n}</option>)}</select></div>
              ))}
            </div>
            <div><label className="label">Your review</label><textarea name="comment" rows={3} required minLength={10} className="input" placeholder="What went well? Anything others should know?" /></div>
            <button className="btn-primary">Publish review</button>
          </form>
        </section>
      )}
      {review && (
        <section className="card mt-8 p-6"><h2 className="h2">Your review</h2><div className="mt-2"><Stars value={reviewScore(review)} /></div><p className="mt-2">“{review.comment}”</p>{review.reply && <p className="muted mt-2">Reply: {review.reply}</p>}</section>
      )}

      {["hired", "completed", "shortlisting"].includes(job.status) && (
        <section className="mt-8">
          {dispute ? (
            <div className={`card p-5 ${dispute.status === "open" ? "border-l-4 border-amber-500" : ""}`}>
              <p className="font-semibold">Dispute {dispute.status === "open" ? "under review" : "resolved"}</p>
              <p className="muted mt-1">{dispute.reason}</p>
              {dispute.resolution && <p className="mt-2 text-sm"><span className="font-semibold">Resolution:</span> {dispute.resolution}</p>}
            </div>
          ) : (
            <details className="card p-5">
              <summary className="cursor-pointer text-sm font-semibold text-slate-600">Problem with this job? Ask TrademanConnect to step in</summary>
              <form action={raiseDispute} className="mt-3 space-y-3">
                <Back to={back} /><input type="hidden" name="jobId" value={id} />
                <textarea name="reason" required minLength={20} rows={3} className="input" placeholder="Tell us what happened. Our team can see the full conversation history." />
                <button className="btn-danger btn-sm">Raise a dispute</button>
              </form>
            </details>
          )}
        </section>
      )}
    </div>
  );
}
