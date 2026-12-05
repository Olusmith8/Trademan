import { requireUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { reviewScore } from "@/lib/queries";
import { Back, Badge, Stars, date } from "@/components/ui";
import { adminHideReview } from "@/app/actions";

export const metadata = { title: "Admin · Reviews" };

export default async function AdminReviews() {
  await requireUser("admin"); // checked here, not only in the layout: layouts don't re-run on client navigation
  const reviews = await prisma.review.findMany({ orderBy: { createdAt: "desc" }, take: 200, include: { trade: { select: { businessName: true } }, homeowner: { select: { name: true } } } });
  return (
    <div>
      <h1 className="h1">Reviews</h1>
      <p className="muted">Reviews can only be left by the homeowner of a hired, completed job. Hide abusive or fraudulent content here.</p>
      <div className="card mt-4 overflow-x-auto">
        <table className="table">
          <thead><tr><th>Trade</th><th>By</th><th>Rating</th><th>Comment</th><th>Date</th><th></th></tr></thead>
          <tbody>
            {reviews.map((r) => (
              <tr key={r.id} className={r.hidden ? "opacity-50" : ""}>
                <td>{r.trade.businessName}</td><td>{r.homeowner.name}</td>
                <td><Stars value={reviewScore(r)} /></td>
                <td className="max-w-sm">{r.comment}{r.hidden && <> <Badge color="red">Hidden</Badge></>}</td><td className="whitespace-nowrap">{date(r.createdAt)}</td>
                <td><form action={adminHideReview}><Back to="/admin/reviews" /><input type="hidden" name="reviewId" value={r.id} /><input type="hidden" name="hidden" value={r.hidden ? "0" : "1"} /><button className="btn-ghost btn-sm">{r.hidden ? "Restore" : "Hide"}</button></form></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
