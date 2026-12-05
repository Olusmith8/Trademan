"use client";
import { useEffect, useRef, useState } from "react";
import { MAX_PDF_MB } from "@/lib/catalog";


/** Shrink a photo in the browser (a fresh JPEG has no location data, and uploads stay small). Falls back to the file as-is. */
async function shrink(file: File, EDGE: number): Promise<File> {
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, EDGE / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close();
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", 0.85));
    return blob ? new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" }) : file;
  } catch {
    return file; // the server checks it and explains if it can't be used
  }
}

/** File input for job photos with previews. The files stay in the real <input name="photos">, so the form posts them. */
const IMAGE_TYPES = "image/jpeg,image/png,image/webp";
const isPdfFile = (f: File) => f.type === "application/pdf" || /\.pdf$/i.test(f.name);

export function PhotoPicker({ max, name = "photos", edge = 1600, label = "Add photos", allowPdf = false }: { max: number; name?: string; edge?: number; label?: string; allowPdf?: boolean }) {
  const accept = allowPdf ? `${IMAGE_TYPES},application/pdf` : IMAGE_TYPES;
  const input = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [urls, setUrls] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");

  useEffect(() => {
    const u = files.map((f) => (isPdfFile(f) ? "" : URL.createObjectURL(f)));
    setUrls(u);
    if (input.current) {
      const dt = new DataTransfer();
      files.forEach((f) => dt.items.add(f));
      input.current.files = dt.files;
    }
    return () => u.forEach((x) => x && URL.revokeObjectURL(x));
  }, [files]);

  async function add(list: FileList | null) {
    let picked = Array.from(list ?? []).filter((f) => f.type.startsWith("image/") || /\.(jpe?g|png|webp|heic)$/i.test(f.name) || (allowPdf && isPdfFile(f)));
    // A PDF goes on its own (the server turns its pages into images); it replaces anything already chosen.
    const pdf = allowPdf ? picked.find(isPdfFile) : undefined;
    if (pdf) {
      if (pdf.size > MAX_PDF_MB * 1024 * 1024) {
        setNote(`That PDF is ${(pdf.size / 1024 / 1024).toFixed(1)} MB; the limit is ${MAX_PDF_MB} MB. Upload just the certificate page, or a photo of it.`);
        return;
      }
      setNote(picked.length > 1 || files.length ? "A PDF is sent on its own, so it replaced the other files." : "");
      setFiles([pdf]);
      return;
    }
    picked = picked.filter((f) => !isPdfFile(f));
    if (files.some(isPdfFile)) setFiles([]);
    const room = max - files.filter((f) => !isPdfFile(f)).length;
    setNote(picked.length > room ? `Only ${max} photos per job: the extra ${picked.length - room === 1 ? "one was" : "ones were"} left out.` : "");
    setBusy(true);
    const shrunk = await Promise.all(picked.slice(0, Math.max(0, room)).map((f) => shrink(f, edge)));
    setBusy(false);
    setFiles((cur) => [...cur.filter((f) => !isPdfFile(f)), ...shrunk].slice(0, max));
  }

  return (
    <div>
      <div className="flex flex-wrap gap-3">
        {urls.map((u, i) => (
          <div key={u || `pdf-${i}`} className="relative">
            {u
              // eslint-disable-next-line @next/next/no-img-element
              ? <img src={u} alt={`Photo ${i + 1}`} className="h-24 w-24 rounded-lg object-cover ring-1 ring-slate-200" />
              : <div className="grid h-24 w-24 place-items-center rounded-lg bg-red-50 p-1 text-center text-xs text-red-800 ring-1 ring-red-200"><span>📄 PDF<br /><span className="line-clamp-2 break-all text-[10px]">{files[i]?.name}</span></span></div>}
            <button type="button" onClick={() => setFiles((cur) => cur.filter((_, j) => j !== i))} className="absolute -right-2 -top-2 grid h-6 w-6 place-items-center rounded-full bg-slate-800 text-xs text-white" aria-label={`Remove photo ${i + 1}`}>✕</button>
          </div>
        ))}
        {files.length < max && !files.some(isPdfFile) && (
          <label className="grid h-24 w-24 cursor-pointer place-items-center rounded-lg border-2 border-dashed border-slate-300 text-center text-xs text-slate-500 hover:border-brand-400">
            <span>{busy ? "Preparing…" : <>📷<br />{label}</>}</span>
            <input type="file" accept={accept} multiple className="sr-only" onChange={(e) => { void add(e.target.files); e.target.value = ""; }} />
          </label>
        )}
      </div>
      {/* The input the form actually submits (filled from the previews above; works as a plain picker without JavaScript). */}
      <input ref={input} type="file" name={name} accept={accept} multiple className="sr-only" tabIndex={-1} aria-hidden />
      <noscript><input type="file" name={name} accept={accept} multiple className="mt-2 text-sm" /></noscript>
      {note && <p className="mt-2 text-xs text-amber-700">{note}</p>}
    </div>
  );
}
