import { requireUser } from "@/lib/session";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { isExpired } from "@/lib/queries";
import { Back, Badge, date } from "@/components/ui";
import { idTypeLabel } from "@/lib/catalog";
import { adminReviewVerification } from "@/app/actions";

export const metadata = { title: "Admin · Verifications" };

export default async function AdminVerifications() {
  await requireUser("admin"); // checked here, not only in the layout: layouts don't re-run on client navigation
  const soon = new Date(Date.now() + 30 * 864e5);
  const include = { trade: { select: { userId: true, businessName: true } } };
  const [pendingRows, expiringRows] = await Promise.all([
    prisma.verification.findMany({ where: { status: "pending" }, orderBy: { submittedAt: "asc" }, include: { ...include, documents: { orderBy: { position: "asc" }, select: { id: true, width: true, height: true } } } }),
    prisma.verification.findMany({ where: { status: "approved", expiresAt: { lte: soon } }, orderBy: { expiresAt: "asc" }, include }),
  ]);
  const pending = pendingRows.map((v) => ({ t: v.trade, v }));
  const expiring = expiringRows.map((v) => ({ t: v.trade, v }));
  return (
    <div className="space-y-8">
      <section>
        <h1 className="h1">Verification queue ({pending.length})</h1>
        <p className="muted">Oldest first. Rejections require a note that is sent to the trade.</p>
        <div className="mt-4 space-y-3">
          {pending.length === 0 && <p className="card p-6 text-center text-slate-500">Queue is empty 🎉</p>}
          {pending.map(({ t, v }) => (
            <div key={v.id} className="card flex flex-col gap-3 p-4 md:flex-row md:items-center">
              <div className="flex-1">
                <p className="font-semibold">{v.label}{v.docType && ` · ${idTypeLabel(v.docType)}`} <Badge color="amber">{v.kind}</Badge></p>
                <p className="muted"><Link href={`/trades/${t.userId}`} className="link">{t.businessName}</Link>{v.reference && ` · ref ${v.reference}`}{v.expiresAt && ` · expires ${date(v.expiresAt)}`} · submitted {v.submittedAt ? date(v.submittedAt) : "—"}</p>
                <p className="mt-1 text-sm">
                  {v.documents.length
                    ? v.documents.map((d, i) => <a key={d.id} href={`/api/verification-docs/${d.id}`} target="_blank" rel="noopener" className="link mr-3">📄 Open image {i + 1}</a>)
                    : <span className="text-amber-700">No image uploaded{v.kind === "qualification" ? " (optional for qualifications: check the register)" : ""}</span>}
                </p>
                {v.documents.length > 0 && <p className="muted text-xs">Opening an image is recorded in the audit log. Check the name matches {t.businessName}&apos;s account and the dates are current.</p>}
              </div>
              <form action={adminReviewVerification} className="flex flex-wrap gap-2">
                <Back to="/admin/verifications" /><input type="hidden" name="tradeId" value={t.userId} /><input type="hidden" name="itemId" value={v.id} />
                <input name="note" placeholder="Rejection note" className="input w-48" />
                <button name="decision" value="approved" className="btn-brand btn-sm">Approve</button>
                <button name="decision" value="rejected" className="btn-danger btn-sm">Reject</button>
              </form>
            </div>
          ))}
        </div>
      </section>
      <section>
        <h2 className="h2">Expired or expiring within 30 days ({expiring.length})</h2>
        <div className="card mt-3 overflow-x-auto">
          <table className="table">
            <thead><tr><th>Trade</th><th>Item</th><th>Expires</th></tr></thead>
            <tbody>
              {expiring.map(({ t, v }) => <tr key={v.id}><td>{t.businessName}</td><td>{v.label}</td><td className={isExpired(v) ? "font-semibold text-red-700" : "text-amber-700"}>{date(v.expiresAt!)}{isExpired(v) ? " (expired — badge hidden)" : ""}</td></tr>)}
              {expiring.length === 0 && <tr><td colSpan={3} className="text-center text-slate-500">Nothing expiring.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
