import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { isExpired } from "@/lib/queries";
import { CATEGORIES, DOCUMENT_RETENTION_DAYS, ID_TYPES, MAX_DOCUMENT_IMAGES, MAX_PDF_MB, MAX_PDF_PAGES, SKILLS, SKILL_FIRST_HOURS, idTypeLabel } from "@/lib/catalog";
import { PhotoPicker } from "@/components/PhotoPicker";
import { SubmitButton } from "@/components/SubmitButton";
import { Back, Badge, date } from "@/components/ui";
import { submitVerification, updateProfile } from "@/app/actions";
import type { Verification } from "@/lib/types";
import { AccountForms } from "@/components/AccountForms";

export const metadata = { title: "Profile & verification" };

const isoDate = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : undefined);
const statusBadge = (v: Verification) => {
  if (isExpired(v) && v.status === "approved") return <Badge color="red">Expired</Badge>;
  return { missing: <Badge>Not submitted</Badge>, pending: <Badge color="amber">Under review</Badge>, approved: <Badge color="green">Verified</Badge>, rejected: <Badge color="red">Rejected</Badge> }[v.status];
};

const HINTS: Record<Verification["kind"], string> = {
  id: "A clear photo of the page or card showing your photo, name and date of birth, with all four corners in shot. For a card, add the back as the second image.",
  insurance: "It should show your name or business name, the insurer, the cover amount and the dates of cover.",
  qualification: "A photo of the certificate or card helps us check it faster.",
};

/** What's on file for an item: links to your own images, or a note that they were deleted after review. */
function Uploaded({ v }: { v: Verification & { documents: { id: string }[] } }) {
  if (v.documents.length) {
    return <p className="mt-2 text-sm text-slate-600">On file: {v.documents.map((d, i) => <a key={d.id} href={`/api/verification-docs/${d.id}`} target="_blank" rel="noopener" className="link mr-2">image {i + 1}</a>)}</p>;
  }
  if (v.reviewedAt && v.status !== "missing") return <p className="muted mt-2 text-xs">Images deleted after review. We keep only the result{v.expiresAt ? " and expiry date" : ""}.</p>;
  return null;
}

export default async function ProProfile() {
  const user = await requireUser("trade", "/pro/profile");
  const t = await prisma.tradeProfile.findUniqueOrThrow({ where: { userId: user.id }, include: { verifications: { orderBy: { kind: "asc" }, include: { documents: { orderBy: { position: "asc" }, select: { id: true } } } } } });
  const back = "/pro/profile";
  return (
    <div className="space-y-8">
      <div>
        <h1 className="h1">Profile & verification</h1>
        <p className="muted mt-1">Your Member ID is <strong className="font-mono text-slate-700">{t.memberId}</strong>. Quote it whenever you contact us; homeowners see it on your public profile.</p>
      </div>
      <section className="card p-6">
        <h2 className="h2">Verification</h2>
        <p className="muted">Our team checks each document. Expired items automatically remove the badge — we&apos;ll remind you 30 days before.</p>
        <div className="mt-4 space-y-3">
          {t.verifications.map((v) => (
            <details key={v.id} className="rounded-lg border border-slate-200 p-4" open={v.status === "missing" || v.status === "rejected"}>
              <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2">
                <span className="font-medium">{v.label}{v.docType && <span className="muted font-normal"> · {idTypeLabel(v.docType)}</span>}</span>
                <span className="flex items-center gap-2 text-xs text-slate-500">{v.expiresAt && `expires ${date(v.expiresAt)}`} {statusBadge(v)}</span>
              </summary>
              {v.note && <p className="mt-2 text-sm text-red-700">Reviewer note: {v.note}</p>}
              <Uploaded v={v} />
              <form action={submitVerification} className="mt-3 grid gap-3 sm:grid-cols-2">
                <Back to={back} /><input type="hidden" name="itemId" value={v.id} /><input type="hidden" name="kind" value={v.kind} />
                {v.kind === "id" ? (
                  <div><label className="label" htmlFor={`doc-${v.id}`}>Type of ID</label>
                    <select id={`doc-${v.id}`} name="docType" defaultValue={v.docType ?? ""} className="input" required>
                      <option value="" disabled>Choose…</option>
                      {ID_TYPES.map((d) => <option key={d.key} value={d.key}>{d.label}</option>)}
                    </select>
                  </div>
                ) : v.kind === "qualification" ? (
                  <div><label className="label">Name</label><input name="label" defaultValue={v.label} className="input" required /></div>
                ) : (
                  <div><label className="label">Policy number <span className="muted font-normal">(optional)</span></label><input name="reference" defaultValue={v.reference ?? undefined} className="input" /></div>
                )}
                {v.kind === "qualification" && <div><label className="label">Registration number <span className="muted font-normal">(optional)</span></label><input name="reference" defaultValue={v.reference ?? undefined} className="input" /></div>}
                <div><label className="label">Expiry date{v.kind !== "insurance" && <span className="muted font-normal"> (if it has one)</span>}</label><input name="expiresAt" type="date" defaultValue={isoDate(v.expiresAt)} className="input" required={v.kind === "insurance"} /></div>
                <div className="sm:col-span-2">
                  <p className="label">{v.kind === "id" ? "Photo of your ID" : v.kind === "insurance" ? "Your certificate or policy schedule (photo or PDF)" : "Photo of the certificate (optional)"}</p>
                  <PhotoPicker name="documents" max={MAX_DOCUMENT_IMAGES} edge={2400} label={v.kind === "insurance" ? "Add image or PDF" : "Add image"} allowPdf={v.kind === "insurance"} />
                  <p className="muted mt-2 text-xs">{HINTS[v.kind]} {v.kind === "insurance" ? <>Up to {MAX_DOCUMENT_IMAGES} photos (JPEG, PNG or WebP) or one PDF up to {MAX_PDF_MB} MB (we keep its first {MAX_PDF_PAGES} pages).</> : <>Up to {MAX_DOCUMENT_IMAGES} images (JPEG, PNG or WebP).</>} Only our verification team sees them, and we delete them {DOCUMENT_RETENTION_DAYS} days after review.</p>
                </div>
                <div className="sm:col-span-2"><SubmitButton className="btn-brand btn-sm" pending="Uploading…">{v.status === "missing" ? "Submit for review" : "Resubmit for review"}</SubmitButton></div>
              </form>
            </details>
          ))}
          <details className="rounded-lg border border-dashed border-slate-300 p-4">
            <summary className="cursor-pointer text-sm font-semibold text-brand-700">+ Add a qualification or accreditation</summary>
            <form action={submitVerification} className="mt-3 grid gap-3 sm:grid-cols-2">
              <Back to={back} /><input type="hidden" name="kind" value="qualification" />
              <div><label className="label">Name</label><input name="label" placeholder="e.g. Gas Safe, NICEIC, CSCS" className="input" required /></div>
              <div><label className="label">Registration number <span className="muted font-normal">(optional)</span></label><input name="reference" className="input" /></div>
              <div><label className="label">Expiry date <span className="muted font-normal">(if it has one)</span></label><input name="expiresAt" type="date" className="input" /></div>
              <div className="sm:col-span-2">
                <p className="label">Photo of the certificate <span className="muted font-normal">(optional)</span></p>
                <PhotoPicker name="documents" max={MAX_DOCUMENT_IMAGES} edge={2400} label="Add image" />
              </div>
              <div className="sm:col-span-2"><SubmitButton className="btn-brand btn-sm" pending="Uploading…">Submit for review</SubmitButton></div>
            </form>
          </details>
        </div>
      </section>

      <form action={updateProfile} className="card grid gap-4 p-6 sm:grid-cols-2">
        <Back to={back} />
        <h2 className="h2 sm:col-span-2">Public profile</h2>
        <div><label className="label">Business name</label><input name="businessName" defaultValue={t.businessName} className="input" /></div>
        <div><label className="label">Mobile (shared with homeowners whose jobs you unlock)</label><input name="phone" type="tel" defaultValue={user.phone ?? undefined} placeholder="e.g. 07700 900123" className="input" />
          <label className="mt-2 flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" name="whatsapp" defaultChecked={user.whatsappOptIn} className="accent-emerald-600" /> This number is on WhatsApp — homeowners can message me there</label></div>
        <div className="sm:col-span-2"><label className="label">About your business</label><textarea name="bio" rows={4} defaultValue={t.bio} className="input" /></div>
        <div><label className="label">Base postcode</label><input name="postcode" defaultValue={t.postcode} className="input" required /></div>
        <div><label className="label">Service radius (miles)</label><input name="radiusMiles" type="number" min={1} max={100} defaultValue={t.radiusMiles} className="input" /></div>
        <div><label className="label">Years of experience</label><input name="yearsExperience" type="number" min={0} defaultValue={t.yearsExperience} className="input" /></div>
        <div><label className="label">Typical day rate (£, optional)</label><input name="dayRate" type="number" min={0} defaultValue={t.dayRate ?? undefined} className="input" /></div>
        <div className="sm:col-span-2"><label className="label">Trades</label>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-3">{CATEGORIES.map((c) => <label key={c.slug} className="flex items-center gap-2 text-sm"><input type="checkbox" name="trades" value={c.slug} defaultChecked={t.trades.includes(c.slug)} /> {c.name}</label>)}</div>
        </div>
        <fieldset id="skills" className="sm:col-span-2">
          <legend className="label">Specialist skills</legend>
          <p className="muted mb-2 text-xs">Tick the work you do. Homeowners can say what kind of job they need, and jobs that match your skills come to you first, for {SKILL_FIRST_HOURS} hours, before the rest of your trade. Skills only count for the trades ticked above.</p>
          <div className="space-y-2">
            {CATEGORIES.map((c) => (
              <details key={c.slug} open={t.trades.includes(c.slug)} className="rounded-lg border border-slate-200 px-3 py-2">
                <summary className="cursor-pointer text-sm font-semibold">{c.icon} {c.name}{t.trades.includes(c.slug) && <span className="muted ml-2 font-normal">{t.skills.filter((k) => k.startsWith(`${c.slug}:`)).length} ticked</span>}</summary>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  {SKILLS[c.slug].map((sk) => <label key={sk.key} className="flex items-center gap-2 text-sm"><input type="checkbox" name="skills" value={sk.key} defaultChecked={t.skills.includes(sk.key)} /> {sk.label}</label>)}
                </div>
              </details>
            ))}
          </div>
        </fieldset>
        <button className="btn-primary sm:col-span-2 sm:justify-self-start">Save profile</button>
      </form>
      <AccountForms user={user} back={back} withPhone={false} withPostcode={false} />
    </div>
  );
}
