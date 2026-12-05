import { currentUser } from "@/lib/session";
import { resendVerification } from "@/app/actions";

/** Shown on every page to a signed-in person who hasn't confirmed their email yet. */
export default async function VerifyEmailBanner() {
  const u = await currentUser();
  if (!u || u.emailVerifiedAt) return null;
  const what = u.role === "trade" ? "to unlock leads and appear in search" : u.role === "homeowner" ? "so we can send your jobs to tradespeople" : "";
  return (
    <div className="border-b border-amber-200 bg-amber-50">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-sm text-amber-900">
        <span><strong>Confirm your email address</strong>{what && ` ${what}`}. We sent a link to {u.email}.</span>
        <form action={resendVerification}>
          <input type="hidden" name="back" value="/" />
          <button className="font-semibold underline underline-offset-2 hover:no-underline">Resend email</button>
        </form>
      </div>
    </div>
  );
}
