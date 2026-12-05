import Link from "next/link";
import LiveRefresh from "@/components/LiveRefresh";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { badges, ratingSummary, reviewScore, tradeOverview } from "@/lib/queries";
import { categoryName, skillLabel } from "@/lib/catalog";
import { Stars, VerifiedBadges, date, gbp } from "@/components/ui";

export default async function TradeProfilePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const profile = await prisma.tradeProfile.findUnique({
    where: { userId: id },
    include: {
      user: true, verifications: true,
      reviews: { where: { hidden: false }, orderBy: { createdAt: "desc" }, include: { job: { select: { title: true } }, homeowner: { select: { name: true } } } },
    },
  });
  if (!profile || profile.user.status !== "active" || !profile.user.emailVerifiedAt) notFound();
  const { user } = profile;
  const stats = ratingSummary(profile.reviews);
  const overview = await tradeOverview(id);
  const b = badges(profile.verifications);
  return (
    <div className="mx-auto max-w-5xl px-4 py-8">
      <LiveRefresh topics={[`reviews:trade:${id}`]} intervalMs={15000} />
      <div className="card p-6">
        <div className="flex flex-col gap-4 md:flex-row md:items-start">
          <div className="grid h-20 w-20 shrink-0 place-items-center rounded-2xl bg-brand-100 text-2xl font-bold text-brand-700">{profile.businessName.split(" ").map((w) => w[0]).slice(0, 2).join("")}</div>
          <div className="flex-1">
            <h1 className="h1">{profile.businessName}</h1>
            <p className="muted">{user.name} · {profile.trades.map(categoryName).join(" · ")} · Covers {profile.radiusMiles} miles around {profile.postcode.split(" ")[0]}</p>
            <div className="mt-2 flex flex-wrap items-center gap-2"><VerifiedBadges b={b} /><span className="text-xs text-slate-500">Member ID <span className="font-mono">{profile.memberId}</span></span></div>
          </div>
          <Link href={`/post-job?category=${profile.trades[0]}`} className="btn-primary">Request a quote</Link>
        </div>
        {profile.skills.length > 0 && (
          <div className="mt-5">
            <h2 className="text-sm font-semibold text-slate-700">Specialist skills</h2>
            <div className="mt-2 flex flex-wrap gap-1.5">{profile.skills.map((k) => <span key={k} className="rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-700">{skillLabel(k)}</span>)}</div>
          </div>
        )}
        <p className="mt-5 whitespace-pre-line text-slate-700">{profile.bio || "This tradesperson hasn't added a description yet."}</p>
        <dl className="mt-6 grid grid-cols-2 gap-4 border-t border-slate-100 pt-5 text-sm md:grid-cols-4">
          <div><dt className="muted">Experience</dt><dd className="font-semibold">{profile.yearsExperience} years</dd></div>
          <div><dt className="muted">Typical day rate</dt><dd className="font-semibold">{profile.dayRate ? gbp(profile.dayRate) : "On request"}</dd></div>
          <div><dt className="muted">Jobs completed here</dt><dd className="font-semibold">{overview.completed}</dd></div>
          <div><dt className="muted">Usually replies</dt><dd className="font-semibold">within {profile.responseHours}h</dd></div>
        </dl>
      </div>

      <div className="mt-6 grid gap-6 md:grid-cols-3">
        <aside className="card h-fit p-5">
          <h2 className="h2">Rating breakdown</h2>
          {stats.count ? (
            <>
              <div className="mt-2 flex items-center gap-2"><span className="text-3xl font-bold">{stats.overall.toFixed(1)}</span><Stars value={stats.overall} size="lg" /></div>
              <p className="muted">{stats.count} verified review{stats.count === 1 ? "" : "s"}</p>
              <div className="mt-4 space-y-2">
                {Object.entries(stats.dims).map(([k, v]) => (
                  <div key={k}>
                    <div className="flex justify-between text-sm capitalize"><span>{k}</span><span className="font-semibold">{v.toFixed(1)}</span></div>
                    <div className="h-2 rounded-full bg-slate-100"><div className="h-2 rounded-full bg-amber-400" style={{ width: `${(v / 5) * 100}%` }} /></div>
                  </div>
                ))}
              </div>
            </>
          ) : <p className="muted mt-2">No reviews yet.</p>}
          <div className="mt-5 border-t border-slate-100 pt-4">
            <h3 className="text-sm font-semibold">Checks completed</h3>
            <ul className="mt-2 space-y-1 text-sm">
              <li>{b.id ? "✅" : "⬜"} Photo ID</li>
              <li>{b.insurance ? "✅" : b.insuranceExpired ? "⚠️" : "⬜"} Public liability insurance{b.insuranceExpired ? " (expired)" : ""}</li>
              {b.qualifications.map((q) => <li key={q}>✅ {q}</li>)}
            </ul>
          </div>
        </aside>
        <section className="space-y-3 md:col-span-2">
          <h2 className="h2">Reviews</h2>
          {profile.reviews.length === 0 && <p className="muted">Reviews appear here once homeowners complete jobs.</p>}
          {profile.reviews.map((r) => (
            <article key={r.id} className="card p-5">
              <div className="flex items-center justify-between"><Stars value={reviewScore(r)} /><span className="muted">{date(r.createdAt)}</span></div>
              <p className="mt-1 text-sm font-semibold">{r.job.title}</p>
              <p className="mt-2 text-slate-700">“{r.comment}”</p>
              <p className="muted mt-2 text-xs">Quality {r.quality} · Reliability {r.reliability} · Value {r.value} · Tidiness {r.tidiness} — {r.homeowner.name.split(" ")[0]}, verified job</p>
              {r.reply && <div className="mt-3 rounded-lg bg-slate-50 p-3 text-sm"><span className="font-semibold">Response from {profile.businessName}:</span> {r.reply}</div>}
            </article>
          ))}
        </section>
      </div>
    </div>
  );
}
