import Link from "next/link";
import { MAX_UNLOCKS_PER_JOB, STALE_UNLOCK_DAYS, unlockPriceLabel } from "@/lib/catalog";

export const metadata = { title: "For tradespeople" };

export default function ForTrades() {
  return (
    <div>
      <section className="bg-brand-800 text-white">
        <div className="mx-auto max-w-5xl px-4 py-16 text-center">
          <h1 className="text-4xl font-extrabold">{unlockPriceLabel} a lead. That&apos;s it.</h1>
          <p className="mx-auto mt-4 max-w-2xl text-lg text-brand-100">No membership, no credits, no bidding. Browse jobs for free, unlock the ones you want for a flat {unlockPriceLabel}, and only {MAX_UNLOCKS_PER_JOB} trades can ever unlock each job.</p>
          <Link href="/register?as=trade" className="btn-primary mt-6 px-6 py-3 text-base">Join free</Link>
        </div>
      </section>
      <section className="mx-auto grid max-w-5xl gap-4 px-4 py-12 md:grid-cols-3">
        {[
          [`Flat ${unlockPriceLabel} per lead`, "Same price for a tap washer or a loft conversion. No subscriptions, no packs to top up."],
          [`Only ${MAX_UNLOCKS_PER_JOB} trades per job`, `You're never one of 20. Once ${MAX_UNLOCKS_PER_JOB} trades unlock a job it disappears from the feed, so you have a real 50/50 chance.`],
          ["Contact details instantly", "Unlock and you get the homeowner's name, phone, email and full postcode straight away."],
          [`${STALE_UNLOCK_DAYS}-day refund guarantee`, `If the homeowner cancels, or doesn't reply or decide within ${STALE_UNLOCK_DAYS} days, your ${unlockPriceLabel} comes back automatically.`],
          ["Ranked on merit", "Search ranking blends reviews, verification and response time. Nobody can pay for a better position."],
          ["Verified badge", "Upload your ID, insurance and qualifications once. We remind you before anything expires."],
        ].map(([t, d]) => <div key={t} className="card p-5"><h3 className="font-semibold">{t}</h3><p className="muted mt-1">{d}</p></div>)}
      </section>
      <section className="mx-auto max-w-3xl px-4 pb-12">
        <h2 className="h1 text-center">How it works</h2>
        <ol className="mt-6 space-y-3">
          {[
            "Browse leads near you for free: the description, budget, timing and area.",
            `Unlock the ones you want for ${unlockPriceLabel}, paid securely by card through Stripe.`,
            "Call or message the homeowner and send a structured quote with your price range, duration and start date.",
            "The homeowner accepts a quote, and you complete the job and collect a verified review.",
          ].map((step, i) => (
            <li key={i} className="card flex items-start gap-3 p-4"><span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-accent-500 text-sm font-bold text-white">{i + 1}</span><span className="text-sm">{step}</span></li>
          ))}
        </ol>
      </section>
    </div>
  );
}
