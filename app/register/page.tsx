import Link from "next/link";
import { register } from "@/app/actions";
import { CATEGORIES } from "@/lib/catalog";

export const metadata = { title: "Create an account" };

export default async function Register({ searchParams }: { searchParams: Promise<{ as?: string }> }) {
  const trade = (await searchParams).as === "trade";
  return (
    <div className="mx-auto max-w-xl px-4 py-12">
      <div className="mb-4 flex rounded-lg bg-slate-200 p-1 text-sm font-semibold">
        <Link href="/register" className={`flex-1 rounded-md py-2 text-center ${!trade ? "bg-white shadow" : "text-slate-600"}`}>I need a tradesperson</Link>
        <Link href="/register?as=trade" className={`flex-1 rounded-md py-2 text-center ${trade ? "bg-white shadow" : "text-slate-600"}`}>I&apos;m a tradesperson</Link>
      </div>
      <div className="card p-6">
        <h1 className="h1">{trade ? "Join as a tradesperson" : "Create your account"}</h1>
        {trade && <p className="muted mt-1">Free to join. No membership or credits — unlock the leads you want for a flat £2.50 each.</p>}
        <form action={register} className="mt-5 grid gap-4 sm:grid-cols-2">
          <input type="hidden" name="role" value={trade ? "trade" : "homeowner"} />
          <div><label className="label">Full name</label><input name="name" required maxLength={80} className="input" autoComplete="name" /></div>
          {trade && <div><label className="label">Business name</label><input name="businessName" maxLength={100} className="input" autoComplete="organization" /></div>}
          <div><label className="label">Email</label><input name="email" type="email" required maxLength={254} className="input" autoComplete="email" /></div>
          <div><label className="label">Postcode</label><input name="postcode" required maxLength={10} className="input" autoComplete="postal-code" /></div>
          {trade && <div><label className="label">Mobile</label><input name="phone" type="tel" maxLength={20} className="input" autoComplete="tel" /></div>}
          <div className={trade ? "" : "sm:col-span-2"}><label className="label">Password</label><input name="password" type="password" required minLength={10} maxLength={128} className="input" autoComplete="new-password" placeholder="10+ characters" /></div>
          {trade && (
            <div className="sm:col-span-2">
              <label className="label">Your trades</label>
              <div className="grid grid-cols-2 gap-2">
                {CATEGORIES.map((c) => <label key={c.slug} className="flex items-center gap-2 text-sm"><input type="checkbox" name="trades" value={c.slug} /> {c.name}</label>)}
              </div>
            </div>
          )}
          <p className="muted text-xs sm:col-span-2">Use at least 10 characters; a short phrase of random words works well. We use your details to run your account and share them only as our <Link href="/privacy" className="link">privacy notice</Link> explains.</p>
          <button className="btn-primary py-2.5 sm:col-span-2">Create account</button>
        </form>
        <p className="muted mt-4 text-center">Already registered? <Link href="/login" className="link">Log in</Link></p>
      </div>
    </div>
  );
}
