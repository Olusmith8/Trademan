import Link from "next/link";
import { BUDGETS, PROPERTY_TYPES, TIMINGS } from "@/lib/catalog";
import { currentUser } from "@/lib/session";
import { postJob } from "@/app/actions";
import { TradeSkillPicker } from "@/components/TradeSkillPicker";
import { PhotoPicker } from "@/components/PhotoPicker";
import { SubmitButton } from "@/components/SubmitButton";
import { MAX_JOB_PHOTOS as MAX_PHOTOS } from "@/lib/catalog";

export const metadata = { title: "Post a job" };

export default async function PostJob({ searchParams }: { searchParams: Promise<{ category?: string }> }) {
  const sp = await searchParams;
  const user = await currentUser();
  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <h1 className="h1">Post a job</h1>
      <p className="muted mt-1">Free and takes 2 minutes. Up to 2 verified local trades will send structured quotes.</p>
      {user && user.role !== "homeowner" && <p className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">You&apos;re signed in as a {user.role}. Log out and use a homeowner account to post jobs.</p>}
      <form action={postJob} className="mt-6 space-y-6">
        <fieldset className="card space-y-4 p-6">
          <legend className="h2 px-1">1. What needs doing?</legend>
          <TradeSkillPicker initialCategory={sp.category} />
          <div><label className="label" htmlFor="title">Job title</label><input id="title" name="title" required minLength={5} maxLength={90} className="input" placeholder="e.g. Replace kitchen tap and fix leak under sink" /></div>
          <div>
            <label className="label" htmlFor="description">Describe the job</label>
            <textarea id="description" name="description" required minLength={30} maxLength={5000} rows={5} className="input" placeholder="Include sizes, materials, access, and anything already tried. The more detail, the more accurate the quotes." />
            <p className="muted mt-1 text-xs">Don&apos;t put phone numbers or your full address in the description. Your contact details are shared only with the 2 verified trades who take your job.</p>
          </div>
          <div>
            <p className="label">Photos <span className="muted font-normal">(optional, up to {MAX_PHOTOS})</span></p>
            <PhotoPicker max={MAX_PHOTOS} />
            <p className="muted mt-2 text-xs">Photos help trades quote accurately. We remove hidden location data from every photo, and automatically blur phone numbers, email and web addresses, postcodes and number plates we spot, so trades only see them once they&apos;ve unlocked your job.</p>
          </div>
        </fieldset>

        <fieldset className="card grid gap-4 p-6 sm:grid-cols-2">
          <legend className="h2 px-1">2. Details</legend>
          <div><label className="label">Budget</label><select name="budget" className="input" required>{BUDGETS.map((b) => <option key={b.key} value={b.key}>{b.label}</option>)}</select></div>
          <div><label className="label">When</label><select name="timing" className="input" required>{TIMINGS.map((b) => <option key={b.key} value={b.key}>{b.label}</option>)}</select></div>
          <div><label className="label">Property type</label><select name="propertyType" className="input">{PROPERTY_TYPES.map((b) => <option key={b.key} value={b.key}>{b.label}</option>)}</select></div>
          <div><label className="label">Job postcode</label><input name="postcode" required defaultValue={user?.postcode} className="input" placeholder="e.g. M1 4BT" /></div>
          {user && (
            <div className="sm:col-span-2">
              <label className="label" htmlFor="phone">Mobile / phone number</label>
              <input id="phone" name="phone" type="tel" required defaultValue={user.phone ?? ""} className="input" placeholder="e.g. 07700 900123" autoComplete="tel" />
              <label className="mt-2 flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" name="whatsapp" defaultChecked={user.whatsappOptIn} className="accent-emerald-600" /> This number is on WhatsApp — trades can message me there</label>
              <p className="muted mt-1 text-xs">So the trades who take your job can call or WhatsApp you. Saved to your <Link href="/account/profile" className="link">profile</Link>.</p>
            </div>
          )}
        </fieldset>

        {!user && (
          <fieldset className="card grid gap-4 p-6 sm:grid-cols-2">
            <legend className="h2 px-1">3. Your account</legend>
            <p className="muted sm:col-span-2">We&apos;ll create your free account so you can manage quotes. Already have one? <Link href="/login?next=/post-job" className="link">Log in</Link></p>
            <div><label className="label">Name</label><input name="name" required maxLength={80} className="input" autoComplete="name" /></div>
            <div><label className="label">Email</label><input name="email" type="email" required maxLength={254} className="input" autoComplete="email" /></div>
            <div><label className="label">Mobile / phone number</label><input name="phone" type="tel" required className="input" placeholder="e.g. 07700 900123" autoComplete="tel" /><label className="mt-2 flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" name="whatsapp" defaultChecked={true} className="accent-emerald-600" /> This number is on WhatsApp — trades can message me there</label></div>
            <div><label className="label">Password</label><input name="password" type="password" required minLength={10} maxLength={128} className="input" autoComplete="new-password" placeholder="10+ characters" /></div>
          </fieldset>
        )}
        {!user && <p className="muted text-xs">By posting you create a free account. We share your contact details only with the trades who unlock your job. See our <Link href="/privacy" className="link">privacy notice</Link>.</p>}
        {user && user.role !== "homeowner" ? <button className="btn-primary w-full py-3 text-base" disabled>Post job & get quotes</button> : <SubmitButton className="btn-primary w-full py-3 text-base" pending="Posting your job…">Post job & get quotes</SubmitButton>}
      </form>
    </div>
  );
}
