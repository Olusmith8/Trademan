import Link from "next/link";
import { requestPasswordReset } from "@/app/actions";

export const metadata = { title: "Forgot your password?" };

export default function ForgotPassword() {
  return (
    <div className="mx-auto max-w-md px-4 py-12">
      <div className="card p-6">
        <h1 className="h1">Forgot your password?</h1>
        <p className="muted mt-1">Enter the email you sign in with and we&apos;ll send you a link to choose a new password.</p>
        <form action={requestPasswordReset} className="mt-5 space-y-4">
          <div><label className="label" htmlFor="fp-email">Email</label><input id="fp-email" name="email" type="email" required maxLength={254} className="input" autoComplete="email" autoFocus /></div>
          <button className="btn-brand w-full py-2.5">Email me a reset link</button>
        </form>
        <p className="muted mt-4 text-center"><Link href="/login" className="link">Back to log in</Link></p>
      </div>
    </div>
  );
}
