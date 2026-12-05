import Link from "next/link";
import type { User } from "@/lib/types";
import { prisma } from "@/lib/prisma";
import { currentSession } from "@/lib/session";
import { pendingEmailChange } from "@/lib/email-verification";
import { LIMITS, PASSWORD_MAX, PASSWORD_MIN } from "@/lib/security";
import { Back, ago } from "@/components/ui";
import { changePassword, deleteAccount, signOutOtherDevices, updateAccount } from "@/app/actions";

/** Personal details, password, signed-in devices and data rights, shared by the homeowner and trade profile pages. */
export async function AccountForms({ user, back, withPhone = true, withPostcode = true }: { user: User; back: string; withPhone?: boolean; withPostcode?: boolean }) {
  const homeowner = user.role === "homeowner";
  const [sessions, current, pendingEmail] = await Promise.all([
    prisma.session.findMany({ where: { userId: user.id, mfaPending: false, expiresAt: { gt: new Date() } }, orderBy: { lastSeenAt: "desc" }, select: { id: true, device: true, createdAt: true, lastSeenAt: true } }),
    currentSession(),
    pendingEmailChange(user.id),
  ]);
  const others = sessions.filter((s) => s.id !== current?.id).length;
  return (
    <>
      <form action={updateAccount} className="card space-y-4 p-6">
        <Back to={back} />
        <div><h2 className="h2">Your details</h2><p className="muted">{homeowner ? "Shared only with the trades who unlock your jobs, so they can contact you." : "Used to sign in and for messages from TrademanConnect."}</p></div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div><label className="label" htmlFor="acc-name">Full name</label><input id="acc-name" name="name" required maxLength={LIMITS.name} defaultValue={user.name} className="input" autoComplete="name" /></div>
          <div><label className="label" htmlFor="acc-email">Email</label><input id="acc-email" name="email" type="email" required maxLength={LIMITS.email} defaultValue={user.email} className="input" autoComplete="email" />
            {pendingEmail && <p className="mt-1 text-xs text-amber-700">Waiting for you to confirm <strong>{pendingEmail}</strong>. Check that inbox for our link.</p>}</div>
          {withPhone && <div><label className="label" htmlFor="acc-phone">Mobile / phone{homeowner ? "" : " (optional)"}</label><input id="acc-phone" name="phone" type="tel" required={homeowner} maxLength={LIMITS.phone} defaultValue={user.phone ?? ""} placeholder="e.g. 07700 900123" className="input" autoComplete="tel" />
            {homeowner && <><input type="hidden" name="whatsappField" value="1" /><label className="mt-2 flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" name="whatsapp" defaultChecked={user.whatsappOptIn} className="accent-emerald-600" /> This number is on WhatsApp — trades can message me there</label></>}</div>}
          {withPostcode && <div><label className="label" htmlFor="acc-postcode">Home postcode</label><input id="acc-postcode" name="postcode" required maxLength={LIMITS.postcode} defaultValue={user.postcode} className="input" autoComplete="postal-code" /></div>}
          <div className="sm:col-span-2"><label className="label" htmlFor="acc-current">Current password <span className="font-normal text-slate-500">(only needed to change your email)</span></label><input id="acc-current" name="currentPassword" type="password" maxLength={PASSWORD_MAX} className="input sm:max-w-xs" autoComplete="current-password" /></div>
        </div>
        <button className="btn-brand">Save details</button>
      </form>

      <form action={changePassword} className="card space-y-4 p-6">
        <Back to={back} />
        <div><h2 className="h2">Change password</h2><p className="muted">At least {PASSWORD_MIN} characters. A short phrase of three or four random words is strong and easy to remember. Other devices are signed out when you change it.</p></div>
        <div className="grid gap-4 sm:grid-cols-3">
          <div><label className="label" htmlFor="pw-current">Current password</label><input id="pw-current" name="currentPassword" type="password" required maxLength={PASSWORD_MAX} className="input" autoComplete="current-password" /></div>
          <div><label className="label" htmlFor="pw-new">New password</label><input id="pw-new" name="newPassword" type="password" required minLength={PASSWORD_MIN} maxLength={PASSWORD_MAX} className="input" autoComplete="new-password" /></div>
          <div><label className="label" htmlFor="pw-confirm">Confirm new password</label><input id="pw-confirm" name="confirmPassword" type="password" required minLength={PASSWORD_MIN} maxLength={PASSWORD_MAX} className="input" autoComplete="new-password" /></div>
        </div>
        <button className="btn-ghost">Change password</button>
      </form>

      <section className="card space-y-3 p-6">
        <h2 className="h2">Signed-in devices</h2>
        <ul className="divide-y divide-slate-100 text-sm">
          {sessions.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span className="font-medium">{s.device ?? "Unknown device"}{s.id === current?.id && <span className="ml-2 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-700">This device</span>}</span>
              <span className="muted text-xs">signed in {ago(s.createdAt)} · last active {ago(s.lastSeenAt)}</span>
            </li>
          ))}
        </ul>
        {others > 0 && <form action={signOutOtherDevices}><Back to={back} /><button className="btn-ghost btn-sm">Sign out of {others} other device{others === 1 ? "" : "s"}</button></form>}
      </section>

      {user.role !== "admin" && (
        <section className="card space-y-4 p-6">
          <div><h2 className="h2">Privacy &amp; your data</h2><p className="muted">See what we hold and why in our <Link href="/privacy" className="link">privacy notice</Link>.</p></div>
          <div className="flex flex-wrap items-center gap-3">
            <a href="/api/account/export" className="btn-ghost btn-sm" download>⬇ Download my data</a>
            <span className="muted text-xs">A copy of your account, jobs, quotes, messages and reviews (JSON).</span>
          </div>
          <details className="rounded-lg border border-red-200 p-4">
            <summary className="cursor-pointer text-sm font-semibold text-red-700">Delete my account</summary>
            <form action={deleteAccount} className="mt-3 space-y-3">
              <Back to={back} />
              <p className="text-sm text-slate-600">This removes your name, email, phone and postcode, signs you out everywhere and {homeowner ? "cancels your open jobs (trades who unlocked them are refunded)" : "removes your public profile and withdraws pending quotes"}. Payment records are kept for 6 years, anonymised, because the law requires it. This can&apos;t be undone.</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <div><label className="label" htmlFor="del-pw">Your password</label><input id="del-pw" name="password" type="password" required maxLength={PASSWORD_MAX} className="input" autoComplete="current-password" /></div>
                <div><label className="label" htmlFor="del-confirm">Type DELETE to confirm</label><input id="del-confirm" name="confirm" required pattern="[Dd][Ee][Ll][Ee][Tt][Ee]" className="input" autoComplete="off" /></div>
              </div>
              <button className="btn-danger btn-sm">Permanently delete my account</button>
            </form>
          </details>
        </section>
      )}
    </>
  );
}
