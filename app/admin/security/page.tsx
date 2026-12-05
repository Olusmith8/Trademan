import { requireUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { currentSession } from "@/lib/session";
import { mfaStatus } from "@/lib/mfa";
import { Back, ago } from "@/components/ui";
import { RegenerateCodes } from "@/components/TwoFactorForms";
import { signOutOtherDevices } from "@/app/actions";

export const metadata = { title: "Admin · Your security" };

export default async function AdminSecurity() {
  const user = await requireUser("admin"); // checked here, not only in the layout: layouts don't re-run on client navigation
  const [status, current, sessions] = await Promise.all([
    mfaStatus(user.id),
    currentSession(),
    prisma.session.findMany({ where: { userId: user.id, mfaPending: false, expiresAt: { gt: new Date() } }, orderBy: { lastSeenAt: "desc" }, select: { id: true, device: true, createdAt: true, lastSeenAt: true } }),
  ]);
  const others = sessions.filter((s) => s.id !== current?.id).length;
  return (
    <div className="space-y-6">
      <h1 className="h1">Your security</h1>

      <section className="card space-y-4 p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="h2">Two-factor authentication</h2>
          <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">On{status.enabledAt ? ` since ${new Date(status.enabledAt).toLocaleDateString("en-GB")}` : ""}</span>
        </div>
        <p className="muted">Required for admin accounts and can&apos;t be turned off. If you lose your phone and your recovery codes, another admin with server access can reset it (<code className="text-xs">npm run mfa:reset</code>).</p>
        <div>
          <p className="text-sm font-semibold">Recovery codes</p>
          <p className={`text-sm ${status.recoveryCodesLeft <= 3 ? "font-semibold text-red-700" : "text-slate-600"}`}>{status.recoveryCodesLeft} of 10 unused</p>
        </div>
        <RegenerateCodes />
      </section>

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
        {others > 0 && <form action={signOutOtherDevices}><Back to="/admin/security" /><button className="btn-ghost btn-sm">Sign out of {others} other device{others === 1 ? "" : "s"}</button></form>}
      </section>
    </div>
  );
}
