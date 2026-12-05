import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { categoryIcon, categoryName } from "@/lib/catalog";
import { JobStatusBadge, Empty, Stat, ago } from "@/components/ui";

export const metadata = { title: "My jobs" };

export default async function Account() {
  const user = await requireUser("homeowner", "/account");
  const jobs = await prisma.job.findMany({
    where: { homeownerId: user.id },
    include: { quotes: { where: { status: { not: "withdrawn" } }, select: { status: true } }, review: { select: { id: true } } },
    orderBy: { createdAt: "desc" },
  });
  const active = jobs.filter((j) => ["open", "shortlisting", "hired"].includes(j.status));
  const newQuotes = jobs.reduce((s, j) => s + j.quotes.filter((q) => q.status === "submitted").length, 0);
  const awaitingReview = jobs.filter((j) => j.status === "completed" && !j.review);
  return (
    <div className="mx-auto max-w-5xl px-4 py-8">
      <div className="flex items-center justify-between">
        <div><h1 className="h1">Hi {user.name.split(" ")[0]} 👋</h1><p className="muted">Manage your jobs, quotes and tradespeople.</p></div>
        <div className="flex gap-2"><Link href="/account/profile" className="btn-ghost">My profile</Link><Link href="/post-job" className="btn-primary">+ Post a job</Link></div>
      </div>
      <div className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Active jobs" value={active.length} />
        <Stat label="New quotes" value={newQuotes} hint="waiting for your decision" />
        <Stat label="Completed" value={jobs.filter((j) => j.status === "completed").length} />
        <Stat label="Reviews to leave" value={awaitingReview.length} />
      </div>
      <h2 className="h2 mt-8">Your jobs</h2>
      <div className="mt-3 space-y-3">
        {jobs.length === 0 && <Empty title="You haven't posted any jobs yet" action={{ href: "/post-job", label: "Post your first job" }} />}
        {jobs.map((j) => {
          const fresh = j.quotes.filter((q) => q.status === "submitted").length;
          return (
            <Link key={j.id} href={`/account/jobs/${j.id}`} className="card flex items-center gap-4 p-4 transition hover:ring-brand-300">
              <span className="text-2xl">{categoryIcon(j.category)}</span>
              <div className="flex-1">
                <div className="flex flex-wrap items-center gap-2"><span className="font-semibold">{j.title}</span><JobStatusBadge status={j.status} awaiting={j.tradeCompletedAt} /></div>
                <p className="muted">{categoryName(j.category)} · {j.postcode} · posted {ago(j.createdAt)}</p>
              </div>
              <div className="text-right text-sm">
                <div className="font-semibold">{j.quotes.length} quote{j.quotes.length === 1 ? "" : "s"}</div>
                {fresh > 0 && <div className="text-accent-600">{fresh} new</div>}
                {j.status === "completed" && !j.review && <div className="text-accent-600">Leave a review</div>}
              </div>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
