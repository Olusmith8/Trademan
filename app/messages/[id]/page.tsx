import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { conversation } from "@/lib/queries";
import Conversation from "@/components/Conversation";
import { Back, QuoteStatusBadge, priceRange } from "@/components/ui";
import { sendMessage } from "@/app/actions";
import WhatsAppButton, { homeownerIntro, tradeIntro } from "@/components/WhatsAppButton";
import LiveRefresh from "@/components/LiveRefresh";

export default async function ThreadPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser(["homeowner", "trade"], `/messages/${id}`);
  const thread = await conversation(id);
  if (!thread || (thread.homeownerId !== user.id && thread.tradeId !== user.id)) notFound();
  const { job } = thread;
  const [quote, unlock] = await Promise.all([
    prisma.quote.findFirst({ where: { jobId: job.id, tradeId: thread.tradeId, status: { not: "withdrawn" } } }),
    prisma.unlock.findUnique({ where: { jobId_tradeId: { jobId: job.id, tradeId: thread.tradeId } } }),
  ]);
  const unlocked = unlock?.status === "paid" || quote?.status === "hired";
  // Reading the conversation clears its "new message" notifications.
  await prisma.notification.updateMany({ where: { userId: user.id, read: false, href: `/messages/${id}` }, data: { read: true } });
  const isHomeowner = user.id === thread.homeownerId;
  const other = isHomeowner ? thread.trade.businessName : thread.homeowner.name;
  const otherUser = isHomeowner ? thread.trade.user : thread.homeowner;
  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <LiveRefresh topics={[`thread:${id}`]} intervalMs={4000} />
      <Link href="/messages" className="link text-sm">← All messages</Link>
      <div className="card mt-2 flex flex-wrap items-center justify-between gap-3 p-4">
        <div>
          <h1 className="text-lg font-bold">{other}</h1>
          <Link href={isHomeowner ? `/account/jobs/${job.id}` : `/pro/leads/${job.id}`} className="muted hover:underline">{job.title}</Link>
        </div>
        {quote && <div className="text-right text-sm"><QuoteStatusBadge status={quote.status} /><div className="font-semibold">{priceRange(quote.priceLow, quote.priceHigh)}</div></div>}
      </div>
      <div className={`mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg p-3 text-sm ${unlocked ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-800"}`}>
        <span>{unlocked ? <>🔓 Contact details unlocked — 📞 {otherUser.phone ?? "not provided"} · ✉️ {otherUser.email}{!isHomeowner && ` · Job postcode ${job.postcode}`}</>
          : <>🔒 This conversation is closed because the unlock was refunded.</>}</span>
        {unlocked && (isHomeowner
          ? <WhatsAppButton to={thread.trade.user} label={thread.trade.user.name.split(" ")[0]} text={homeownerIntro(thread.trade.user.name, user.name, job.title)} size="sm" />
          : <WhatsAppButton to={thread.homeowner} label={thread.homeowner.name.split(" ")[0]} text={tradeIntro(thread.homeowner.name, { name: user.name, businessName: thread.trade.businessName }, job.title)} size="sm" />)}
      </div>
      <div className="mt-4 rounded-xl bg-slate-100 p-4"><Conversation thread={thread} viewerId={user.id} /></div>
      {job.status !== "removed" && unlocked && (
        <form action={sendMessage} className="mt-3 flex gap-2">
          <Back to={`/messages/${id}`} /><input type="hidden" name="threadId" value={id} />
          <textarea name="body" required rows={2} className="input flex-1" placeholder="Write a message…" />
          <button className="btn-brand self-end">Send</button>
        </form>
      )}
    </div>
  );
}
