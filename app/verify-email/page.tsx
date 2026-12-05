import Link from "next/link";
import { currentUser } from "@/lib/session";
import { inspectEmailToken } from "@/lib/email-verification";
import { confirmEmail, resendVerification } from "@/app/actions";

export const metadata = { title: "Confirm your email", referrer: "no-referrer" };

/** Landing page for emailed links. Confirming is a button (POST), so link scanners that open the page don't use the link. */
export default async function VerifyEmail({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const token = String((await searchParams).token ?? "").slice(0, 100);
  const [state, me] = await Promise.all([inspectEmailToken(token), currentUser()]);
  const canResend = me && !me.emailVerifiedAt;
  return (
    <div className="mx-auto max-w-md px-4 py-12">
      <div className="card space-y-4 p-6">
        {state.status === "valid" ? (
          <>
            <h1 className="h1">{state.purpose === "change" ? "Confirm your new email" : "Confirm your email"}</h1>
            <p className="muted">
              {state.purpose === "change" ? "Your sign-in email will change to " : "Confirm that this is your email address: "}
              <strong className="text-slate-900">{state.email}</strong>
            </p>
            <form action={confirmEmail}>
              <input type="hidden" name="token" value={token} />
              <button className="btn-brand w-full py-2.5">Confirm email address</button>
            </form>
          </>
        ) : (
          <>
            <h1 className="h1">{state.status === "used" ? "Link already used" : state.status === "expired" ? "Link expired" : "Link not valid"}</h1>
            <p className="muted">
              {state.status === "used" ? "This link has already been used. If your email is confirmed, there's nothing more to do." : state.status === "expired" ? "Confirmation links work for 24 hours." : "This link isn't valid. Check you copied the whole link from the email."}
            </p>
            {canResend ? (
              <form action={resendVerification}><input type="hidden" name="back" value="/" /><button className="btn-brand w-full py-2.5">Send me a new link</button></form>
            ) : (
              <Link href={me ? "/" : "/login"} className="btn-ghost w-full py-2.5">{me ? "Go to your account" : "Log in"}</Link>
            )}
          </>
        )}
      </div>
    </div>
  );
}
