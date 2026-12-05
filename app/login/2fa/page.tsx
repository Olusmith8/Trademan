import QRCode from "qrcode";
import { redirect } from "next/navigation";
import { currentUser, homeFor, pendingSession } from "@/lib/session";
import { beginEnrolment } from "@/lib/mfa";
import { safeRedirectPath } from "@/lib/security";
import { logout, verifyTwoFactor } from "@/app/actions";
import { SetupConfirm } from "@/components/TwoFactorForms";

export const metadata = { title: "Two-factor authentication" };

export default async function TwoFactor({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const next = safeRedirectPath((await searchParams).next, "");
  const p = await pendingSession();
  if (!p) {
    const u = await currentUser();
    redirect(u ? next || homeFor(u.role) : "/login");
  }
  const cancel = (
    <form action={logout} className="mt-4 text-center"><button className="link text-sm">Cancel and sign out</button></form>
  );

  // Enrolled: ask for the code.
  if (p.user.totpEnabledAt) {
    return (
      <div className="mx-auto max-w-md px-4 py-12">
        <div className="card p-6">
          <h1 className="h1">Two-factor authentication</h1>
          <p className="muted mt-1">Open your authenticator app and enter the 6-digit code for TrademanConnect.</p>
          <form action={verifyTwoFactor} className="mt-5 space-y-4">
            <input type="hidden" name="next" value={next} />
            <div>
              <label className="label" htmlFor="tf-code">Code</label>
              <input id="tf-code" name="code" required autoFocus autoComplete="one-time-code" maxLength={20} placeholder="123 456" className="input text-center font-mono text-lg tracking-widest" />
              <p className="muted mt-1 text-xs">Lost your phone? Enter one of your recovery codes instead (like <span className="font-mono">k7m3q-x9tz2</span>).</p>
            </div>
            <button className="btn-brand w-full py-2.5">Verify</button>
          </form>
          {cancel}
        </div>
      </div>
    );
  }

  // Not enrolled yet (admins must set it up before they can continue).
  const { secret, uri } = await beginEnrolment(p.userId, p.user.email);
  const svg = await QRCode.toString(uri, { type: "svg", margin: 1, errorCorrectionLevel: "M" });
  return (
    <div className="mx-auto max-w-lg px-4 py-12">
      <div className="card space-y-5 p-6">
        <div>
          <h1 className="h1">Set up two-factor authentication</h1>
          <p className="muted mt-1">
            {p.user.role === "admin" ? "Admin accounts can see everyone's personal details, so they need a second step at sign-in." : "Add a second step at sign-in to protect your account."}{" "}
            It takes about a minute.
          </p>
        </div>
        <ol className="space-y-5 text-sm">
          <li>
            <p className="font-semibold">1. Install an authenticator app</p>
            <p className="muted">For example Google Authenticator, Microsoft Authenticator, 1Password or Bitwarden.</p>
          </li>
          <li>
            <p className="font-semibold">2. Scan this QR code with the app</p>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`data:image/svg+xml;utf8,${encodeURIComponent(svg)}`} alt="QR code for your authenticator app" width={192} height={192} className="mt-2 rounded-lg border border-slate-200 bg-white p-2" />
            <details className="mt-2">
              <summary className="cursor-pointer text-slate-600">Can&apos;t scan it? Enter the key by hand</summary>
              <p className="mt-2 break-all rounded bg-slate-50 p-2 font-mono text-sm">{secret.match(/.{1,4}/g)?.join(" ")}</p>
              <p className="muted mt-1 text-xs">Account: {p.user.email} · Time-based · 6 digits</p>
            </details>
          </li>
          <li>
            <p className="mb-2 font-semibold">3. Confirm</p>
            <SetupConfirm next={next} />
          </li>
        </ol>
        {cancel}
      </div>
    </div>
  );
}
