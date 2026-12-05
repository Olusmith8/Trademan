import Link from "next/link";
import { requireUser } from "@/lib/session";
import { threadsFor } from "@/lib/queries";
import { Empty, ago } from "@/components/ui";
import LiveRefresh from "@/components/LiveRefresh";

export const metadata = { title: "Messages" };

export default async function Messages() {
  const user = await requireUser(["homeowner", "trade"], "/messages");
  const threads = await threadsFor(user.id);
  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <LiveRefresh topics={["inbox"]} intervalMs={6000} />
      <h1 className="h1">Messages</h1>
      <div className="mt-4 space-y-2">
        {threads.length === 0 && <Empty title="No conversations yet">Conversations start when a trade quotes on a job.</Empty>}
        {threads.map(({ thread, last, other }) => {
          return (
            <Link key={thread.id} href={`/messages/${thread.id}`} className="card flex items-center gap-3 p-4 hover:ring-brand-300">
              <div className="grid h-10 w-10 place-items-center rounded-full bg-brand-100 font-bold text-brand-700">{other?.[0]}</div>
              <div className="min-w-0 flex-1">
                <div className="flex justify-between"><span className="font-semibold">{other}</span><span className="muted text-xs">{last ? ago(last.createdAt) : ""}</span></div>
                <p className="truncate text-xs text-slate-500">{thread.job.title}</p>
                <p className="truncate text-sm text-slate-700">{last?.senderId === user.id ? "You: " : ""}{last?.body}</p>
              </div>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
