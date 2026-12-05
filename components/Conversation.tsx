import type { ConversationThread } from "@/lib/queries";
import { Badge, ago } from "./ui";

/** Shared message list used by homeowners, trades and (read-only, unredacted) admins. */
export default function Conversation({ thread, viewerId, admin = false }: { thread: ConversationThread; viewerId: string; admin?: boolean }) {
  const nameOf = (id: string) => (id === thread.tradeId ? thread.trade.businessName : id === thread.homeownerId ? thread.homeowner.name : "TrademanConnect");
  return (
    <div className="space-y-3">
      {thread.messages.length === 0 && <p className="muted text-center">No messages yet.</p>}
      {thread.messages.map((m) => {
        const mine = m.senderId === viewerId;
        return (
          <div key={m.id} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
            <div className={`max-w-[80%] rounded-2xl px-4 py-2 text-sm ${mine ? "bg-brand-700 text-white" : "bg-white ring-1 ring-slate-200"}`}>
              <div className={`mb-0.5 text-xs ${mine ? "text-brand-100" : "text-slate-500"}`}>{nameOf(m.senderId)} · {ago(m.createdAt)}</div>
              <p className="whitespace-pre-line">{m.body}</p>
              {admin && m.flagged && <div className="mt-1"><Badge color="red">⚑ {m.flagReason}</Badge></div>}
              {admin && m.originalBody && <p className="mt-1 rounded bg-red-50 p-1 text-xs text-red-800">Original: {m.originalBody}</p>}
            </div>
          </div>
        );
      })}
    </div>
  );
}
