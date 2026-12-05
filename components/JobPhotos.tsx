import { REDACTION_LABELS, type RedactionKind } from "@/lib/photo-redaction";
import type { JobPhotoMeta } from "@/lib/queries";

export const blurredList = (r: string[]) => r.map((k) => REDACTION_LABELS[k as RedactionKind] ?? k).join(", ");
const src = (id: string, blurred?: boolean) => `/api/job-photos/${id}${blurred ? "?v=blurred" : ""}`;

/**
 * Photo grid. `view` decides which copy is linked (the route enforces it anyway):
 * owner/admin see originals with a note of what trades see blurred; a trade sees blurred copies until they unlock.
 */
export function JobPhotos({ photos, view, actions }: { photos: JobPhotoMeta[]; view: "owner" | "admin" | "trade" | "trade-unlocked"; actions?: (p: JobPhotoMeta) => React.ReactNode }) {
  if (!photos.length) return null;
  const blurredView = view === "trade";
  return (
    <div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
        {photos.map((p, i) => (
          <figure key={p.id} className="space-y-1">
            <a href={src(p.id, blurredView)} target="_blank" rel="noopener" className="block overflow-hidden rounded-lg ring-1 ring-slate-200 hover:ring-brand-400">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={src(p.id, blurredView)} alt={`Job photo ${i + 1}`} width={p.width} height={p.height} loading="lazy" className="aspect-[4/3] w-full bg-slate-100 object-cover" />
            </a>
            {(view === "owner" || view === "admin") && p.redactions.length > 0 && (
              <figcaption className="text-xs text-slate-600">
                🔒 Blurred for trades: {blurredList(p.redactions)} · <a href={src(p.id, true)} target="_blank" rel="noopener" className="link">see their view</a>
              </figcaption>
            )}
            {actions?.(p)}
          </figure>
        ))}
      </div>
      {view === "trade" && photos.some((p) => p.redactions.length) && (
        <p className="muted mt-2 text-xs">🔒 Contact details and number plates in these photos are blurred until you unlock the job.</p>
      )}
    </div>
  );
}
