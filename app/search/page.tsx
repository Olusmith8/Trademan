import Link from "next/link";
import { searchTrades } from "@/lib/queries";
import { CATEGORIES, SKILLS, categoryName, isSkillOf, skillLabel } from "@/lib/catalog";
import { Stars, VerifiedBadges, Empty } from "@/components/ui";

export const metadata = { title: "Find a tradesperson" };

export default async function Search({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  // A specialism implies its trade; one from another trade than the chosen one is ignored.
  const skillTrade = sp.skill?.split(":")[0] ?? "";
  const skill = sp.skill && isSkillOf(sp.skill, skillTrade) && (!sp.category || sp.category === skillTrade) ? sp.skill : undefined;
  const category = sp.category || (skill ? skillTrade : undefined);
  const results = await searchTrades({ category, skill, postcode: sp.postcode || undefined, q: sp.q || undefined, verifiedOnly: sp.verified === "1", sort: sp.sort });
  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <h1 className="h1">{category ? `${categoryName(category)}s` : "Tradespeople"}{skill ? ` for ${skillLabel(skill).toLowerCase()}` : ""}{sp.postcode ? ` near ${sp.postcode.toUpperCase()}` : ""}</h1>
      <form className="card mt-4 grid gap-3 p-4 md:grid-cols-7">
        <select name="category" defaultValue={category ?? ""} className="input md:col-span-2" aria-label="Trade">
          <option value="">Any trade</option>
          {CATEGORIES.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}
        </select>
        <select name="skill" defaultValue={skill ?? ""} className="input" aria-label="Specialism">
          <option value="">Any specialism</option>
          {CATEGORIES.filter((c) => !category || c.slug === category).map((c) => (
            <optgroup key={c.slug} label={c.name}>{SKILLS[c.slug].map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}</optgroup>
          ))}
        </select>
        <input name="postcode" defaultValue={sp.postcode} placeholder="Postcode" className="input" />
        <input name="q" defaultValue={sp.q} placeholder="Keyword or Member ID" aria-label="Keyword or Member ID (e.g. TMC-100004)" className="input" />
        <select name="sort" defaultValue={sp.sort ?? "best"} className="input">
          <option value="best">Best match</option><option value="distance">Nearest</option><option value="reviews">Most reviews</option>
        </select>
        <div className="flex items-center gap-3">
          <label className="flex items-center gap-1 text-sm"><input type="checkbox" name="verified" value="1" defaultChecked={sp.verified === "1"} /> Verified</label>
          <button className="btn-brand flex-1">Search</button>
        </div>
      </form>

      <p className="muted mt-4">{results.length} result{results.length === 1 ? "" : "s"} · Ranking uses reviews, verification and response time — never paid placement.</p>

      <div className="mt-4 space-y-3">
        {results.length === 0 && <Empty title="No tradespeople match yet" action={{ href: "/post-job", label: "Post a job instead" }}>Post your job and we&apos;ll notify trades as they join your area.</Empty>}
        {results.map(({ user, profile, distance, stats, badges }) => (
          <Link key={user.id} href={`/trades/${user.id}`} className="card flex flex-col gap-4 p-5 transition hover:ring-brand-300 md:flex-row md:items-center">
            <div className="grid h-14 w-14 shrink-0 place-items-center rounded-xl bg-brand-100 text-lg font-bold text-brand-700">{profile.businessName.split(" ").map((w) => w[0]).slice(0, 2).join("")}</div>
            <div className="flex-1">
              <div className="flex flex-wrap items-center gap-2"><h2 className="font-semibold text-slate-900">{profile.businessName}</h2><VerifiedBadges b={badges} /></div>
              <p className="muted">{profile.trades.map(categoryName).join(" · ")} · {profile.postcode.split(" ")[0]}{distance !== null ? ` · ${distance} mi away` : ""}</p>
              {profile.skills.length > 0 && (
                <div className="mt-1 flex flex-wrap gap-1">
                  {[...profile.skills].sort((a, b) => Number(b === skill) - Number(a === skill)).slice(0, 4).map((k) => <span key={k} className={`rounded-full px-2 py-0.5 text-xs ${k === skill ? "bg-emerald-100 text-emerald-800" : "bg-slate-100 text-slate-600"}`}>{skillLabel(k)}</span>)}
                  {profile.skills.length > 4 && <span className="muted text-xs">+{profile.skills.length - 4} more</span>}
                </div>
              )}
              <p className="mt-1 line-clamp-2 text-sm text-slate-600">{profile.bio}</p>
            </div>
            <div className="shrink-0 text-right">
              {stats.count ? <><Stars value={stats.overall} /><div className="text-sm font-semibold">{stats.overall.toFixed(1)} <span className="muted font-normal">({stats.count})</span></div></> : <span className="muted">No reviews yet</span>}
              <div className="muted text-xs">Replies in ~{profile.responseHours}h</div>
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}
