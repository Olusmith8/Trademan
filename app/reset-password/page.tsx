import Link from "next/link";
import { inspectResetToken } from "@/lib/password-reset";
import { PASSWORD_MAX, PASSWORD_MIN } from "@/lib/security";
import { resetPassword } from "@/app/actions";

export const metadata = { title: "Choose a new password", referrer: "no-referrer" };

/** Landing page for reset links. Opening it changes nothing: the password is only set when the form is sent. */
export default async function ResetPassword({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const token = String((await searchParams).token ?? "").slice(0, 100);
  const state = await inspectResetToken(token);
  return (
    <div className="mx-auto max-w-md px-4 py-12">
      <div className="card space-y-4 p-6">
        {state.status === "valid" ? (
          <>
            <h1 className="h1">Choose a new password</h1>
            <p className="muted">For <strong className="text-slate-900">{state.email}</strong>. At least {PASSWORD_MIN} characters; a short phrase of three or four random words is strong and easy to remember. You&apos;ll be signed out on every device.</p>
            <form action={resetPassword} className="space-y-4">
              <input type="hidden" name="token" value={token} />
              {/* lets password managers save the new password against the right account */}
              <input type="email" name="username" value={state.email} autoComplete="username" readOnly hidden />
              <div><label className="label" htmlFor="rp-new">New password</label><input id="rp-new" name="password" type="password" required minLength={PASSWORD_MIN} maxLength={PASSWORD_MAX} className="input" autoComplete="new-password" autoFocus /></div>
              <div><label className="label" htmlFor="rp-confirm">Confirm new password</label><input id="rp-confirm" name="confirmPassword" type="password" required minLength={PASSWORD_MIN} maxLength={PASSWORD_MAX} className="input" autoComplete="new-password" /></div>
              <button className="btn-brand w-full py-2.5">Set new password</button>
            </form>
          </>
        ) : (
          <>
            <h1 className="h1">{state.status === "used" ? "Link already used" : state.status === "expired" ? "Link expired" : "Link not valid"}</h1>
            <p className="muted">{state.status === "used" ? "This reset link has already been used." : state.status === "expired" ? "Reset links work for 1 hour." : "This link isn't valid. Check you copied the whole link from the email."}</p>
            <Link href="/forgot-password" className="btn-brand w-full py-2.5">Send me a new link</Link>
          </>
        )}
      </div>
    </div>
  );
}
