import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { ratingSummary, reviewScore } from "@/lib/queries";
import { Back, Empty, Stars, date } from "@/components/ui";
import { replyToReview } from "@/app/actions";
import LiveRefresh from "@/components/LiveRefresh";

export const metadata = { title: "Reviews" };

export default async function ProReviews() {
  const user = await requireUser("trade", "/pro/reviews");
  const reviews = await prisma.review.findMany({ where: { tradeId: user.id, hidden: false }, orderBy: { createdAt: "desc" }, include: { homeowner: { select: { name: true } } } });
  const s = { ...ratingSummary(reviews), reviews };
  return (
    <div className="space-y-4">
      <LiveRefresh topics={[`reviews:trade:${user.id}`]} />
      <h1 className="h1">Reviews</h1>
      {s.count > 0 && (
        <div className="card grid grid-cols-2 gap-4 p-5 md:grid-cols-5">
          <div><p className="muted">Overall</p><p className="text-2xl font-bold">{s.overall.toFixed(1)}</p><Stars value={s.overall} /></div>
          {Object.entries(s.dims).map(([k, v]) => <div key={k}><p className="muted capitalize">{k}</p><p className="text-xl font-bold">{v.toFixed(1)}</p></div>)}
        </div>
      )}
      {s.reviews.length === 0 && <Empty title="No reviews yet">Reviews come from homeowners after a hired job is marked complete.</Empty>}
      {s.reviews.map((r) => (
        <div key={r.id} className="card p-5">
          <div className="flex justify-between"><Stars value={reviewScore(r)} /><span className="muted">{r.homeowner.name} · {date(r.createdAt)}</span></div>
          <p className="mt-2">“{r.comment}”</p>
          {r.reply ? <p className="mt-3 rounded bg-slate-50 p-3 text-sm"><b>Your reply:</b> {r.reply}</p> : (
            <form action={replyToReview} className="mt-3 flex gap-2"><Back to="/pro/reviews" /><input type="hidden" name="reviewId" value={r.id} />
              <input name="reply" required minLength={5} className="input" placeholder="Write a public reply…" /><button className="btn-ghost">Reply</button></form>
          )}
        </div>
      ))}
    </div>
  );
}
