import Link from "next/link";
import { CATEGORIES } from "@/lib/catalog";
import { prisma } from "@/lib/prisma";
import Image from "next/image";

const svg = (d: React.ReactNode) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className="h-full w-full" aria-hidden="true">{d}</svg>
);

// Hero shortcuts (the six from the brand banner); More jumps to the full list.
const HERO_TRADES = [
  { label: "Plumbing", href: "/search?category=plumber", icon: svg(<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />) },
  { label: "Electrical", href: "/search?category=electrician", icon: svg(<path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z" />) },
  { label: "Painting & Decorating", href: "/search?category=painter", icon: svg(<><rect x="2" y="2" width="16" height="6" rx="2" /><path d="M10 16v-2a2 2 0 0 1 2-2h8a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2" /><rect x="8" y="16" width="4" height="6" rx="1" /></>) },
  { label: "Joinery", href: "/search?category=carpenter", icon: svg(<><path d="m3 10 9-7 9 7" /><path d="M5 9v12h14V9" /><path d="M9 21v-6h6v6" /></>) },
  { label: "Cleaning", href: "/search?category=cleaner", icon: svg(<><path d="m14 4 6-2" /><path d="m8.5 14.5 5.8-9.9" /><path d="M5.5 13.5c1.5-1 4.5-.6 6 .9 1.5 1.5 1.2 4.3.3 5.8L4 22l-2-2 1.4-3.6" /><path d="m7 17-2 3M10 18l-2 3.5" /></>) },
  { label: "More", href: "#trades", icon: svg(<><circle cx="5" cy="12" r="1.6" fill="currentColor" /><circle cx="12" cy="12" r="1.6" fill="currentColor" /><circle cx="19" cy="12" r="1.6" fill="currentColor" /></>) },
];

// Wording from the brand banner (chosen by the owner).
const TRUST = [
  { label: "Trusted & Verified Tradesmen", icon: svg(<><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /><path d="m9 12 2 2 4-4" /></>) },
  { label: "Quick & Easy Booking", icon: svg(<><circle cx="13" cy="12" r="8" /><path d="M13 8v4l2.5 2.5M2 9h3M1 12h3M2 15h3" /></>) },
  { label: "Safe & Secure Payments", icon: svg(<><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" fill="currentColor" stroke="none" /><path d="m8.5 12 2.5 2.5 4.5-5" stroke="#0a1c55" strokeWidth={2.4} /></>) },
  { label: "Quality Work Guaranteed", icon: svg(<><path d="m11 17 2 2a1 1 0 1 0 3-3" /><path d="m14 14 2.5 2.5a1 1 0 1 0 3-3l-3.88-3.88a3 3 0 0 0-4.24 0l-.88.88a1 1 0 1 1-3-3l2.81-2.81a5.79 5.79 0 0 1 7.06-.87l.47.28a2 2 0 0 0 1.42.25L21 4" /><path d="m21 3 1 11h-2M3 3 2 14l6.5 6.5a1 1 0 1 0 3-3M3 4h8" /></>) },
];

export default async function Home() {
  const verified = await prisma.tradeProfile.count({ where: { user: { status: "active", emailVerifiedAt: { not: null } } } });
  return (
    <>
      <section className="relative overflow-hidden bg-gradient-to-b from-white via-white to-brand-50">
        {/* Photo: right half on desktop, fading into the white text side. */}
        <div className="pointer-events-none absolute inset-y-0 right-0 hidden w-[52%] md:block">
          <Image src="/hero-home.jpg" alt="A couple and a TrademanConnect tradesperson looking at a job on a phone" fill priority sizes="52vw" className="object-cover object-[left_20%]" />
          <div className="absolute inset-y-0 left-0 w-1/4 bg-gradient-to-r from-white via-white/60 to-transparent" />
        </div>
        <div className="relative mx-auto max-w-6xl px-4 pb-10 pt-10 md:pb-20 md:pt-16">
          <div className="max-w-xl md:max-w-[52%]">
            <p className="text-sm font-semibold tracking-[0.2em] text-brand-800 md:text-base">FIND <span className="text-accent-500">•</span> BOOK <span className="text-accent-500">•</span> GET IT DONE</p>
            <h1 className="mt-3 text-4xl font-extrabold leading-[1.1] tracking-tight text-brand-800 md:text-5xl lg:text-6xl">Connect with Trusted Tradesmen, <span className="text-accent-500">Instantly.</span></h1>
            <p className="mt-5 text-lg text-slate-700 md:text-xl">Find skilled professionals for any service, from home repairs to major projects.</p>
            <div className="mt-6 grid grid-cols-3 gap-2 sm:grid-cols-6 sm:gap-3">
              {HERO_TRADES.map((t) => (
                <Link key={t.label} href={t.href} className="flex flex-col items-center justify-center gap-1.5 rounded-xl bg-white px-1 py-3 text-center text-xs font-semibold leading-tight text-brand-800 shadow-sm ring-1 ring-slate-200 transition hover:-translate-y-0.5 hover:ring-accent-400 sm:text-[13px]">
                  <span className="h-7 w-7 text-brand-800">{t.icon}</span>{t.label}
                </Link>
              ))}
            </div>
            <div className="mt-7 flex flex-wrap items-center gap-x-5 gap-y-3">
              <Link href="/post-job" className="inline-flex items-center gap-2 rounded-full bg-accent-500 px-7 py-3.5 text-lg font-bold text-white shadow-lg shadow-accent-500/25 transition hover:bg-accent-600">
                Get Started Today <span aria-hidden="true">→</span>
              </Link>
              <Link href="/for-trades" className="text-sm font-semibold text-brand-700 hover:underline">Are you a tradesperson? Join here</Link>
            </div>
          </div>
          {/* Phone & tablet: the photo sits under the text. */}
          <div className="relative mt-8 h-72 overflow-hidden rounded-2xl sm:h-96 md:hidden">
            <Image src="/hero-home.jpg" alt="" fill sizes="100vw" className="object-cover object-[center_25%]" />
          </div>
        </div>
      </section>

      <section className="relative bg-brand-800 text-white">
        <div className="absolute inset-x-0 bottom-0 h-1.5 bg-gradient-to-r from-brand-800 via-accent-500 to-accent-300" />
        <div className="mx-auto grid max-w-6xl grid-cols-2 gap-y-6 px-4 py-7 md:grid-cols-4 md:divide-x md:divide-accent-500/70">
          {TRUST.map((t) => (
            <div key={t.label} className="flex items-center gap-3 md:justify-center md:px-4">
              <span className="h-10 w-10 shrink-0 text-accent-500 md:h-12 md:w-12">{t.icon}</span>
              <span className="text-sm font-semibold leading-snug md:text-base">{t.label}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="mx-auto -mb-4 max-w-6xl px-4 pt-10">
        <form action="/search" className="card grid gap-3 p-5 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <div>
            <label className="label" htmlFor="category">What do you need?</label>
            <select id="category" name="category" className="input" defaultValue="">
              <option value="">Any trade</option>
              {CATEGORIES.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="postcode">Your postcode</label>
            <input id="postcode" name="postcode" className="input" placeholder="e.g. M1 4BT" />
          </div>
          <button className="btn-brand px-6 py-2.5">Search tradespeople</button>
          <p className="muted text-xs sm:col-span-3">{verified}+ trades listed · ranked by reviews & verification, never by who pays most</p>
        </form>
      </section>

      <section id="trades" className="mx-auto max-w-6xl scroll-mt-20 px-4 py-14">
        <h2 className="text-center text-2xl font-bold">Popular trades</h2>
        <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-6">
          {CATEGORIES.map((c) => (
            <Link key={c.slug} href={`/search?category=${c.slug}`} className="card flex flex-col items-center gap-2 p-4 text-center text-sm font-medium transition hover:-translate-y-0.5 hover:ring-brand-300">
              <span className="text-2xl">{c.icon}</span>{c.name}
            </Link>
          ))}
        </div>
      </section>

      <section className="bg-white py-14">
        <div className="mx-auto max-w-6xl px-4">
          <h2 className="text-center text-2xl font-bold">How TrademanConnect works</h2>
          <div className="mt-8 grid gap-6 md:grid-cols-4">
            {[
              ["1", "Describe your job", "A 2-minute form. Your exact address stays private — trades only see the area."],
              ["2", "Get structured quotes", "Max 2 trades per job — no bidding wars. Each gives a price range, duration and earliest start — easy to compare."],
              ["3", "Compare & chat", "The trades who take your job can contact you directly, and every message is kept on the platform."],
              ["4", "Hire, complete, review", "Mark the job done and rate quality, reliability, value and tidiness."],
            ].map(([n, t, d]) => (
              <div key={n} className="rounded-xl bg-slate-50 p-5">
                <div className="grid h-9 w-9 place-items-center rounded-full bg-accent-500 font-bold text-white">{n}</div>
                <h3 className="mt-3 font-semibold">{t}</h3>
                <p className="muted mt-1">{d}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-14">
        <h2 className="text-center text-2xl font-bold">Why it&apos;s better</h2>
        <div className="mt-8 grid gap-4 md:grid-cols-3">
          {[
            ["🛡️ Living verification", "ID, insurance and qualifications are checked by our team — and the badge disappears the day insurance expires."],
            ["⚖️ Fair for trades", "Trades pay a flat £2.50 per lead, never a membership, and get refunded if a job goes nowhere. So better trades stay."],
            ["💬 Protected conversations", "Every message is kept, so if anything goes wrong our team can see what was agreed and step in."],
          ].map(([t, d]) => (
            <div key={t} className="card p-6"><h3 className="font-semibold">{t}</h3><p className="muted mt-2">{d}</p></div>
          ))}
        </div>
      </section>
    </>
  );
}
