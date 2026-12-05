import "server-only";
import path from "node:path";
import sharp from "sharp";
import { MAX_UPLOAD_BYTES, cleanImage, uploadedFiles } from "./images";
import { createWorker, type Worker } from "tesseract.js";
import { DomainError } from "./domain";
import { MAX_JOB_PHOTOS } from "./catalog";
import { findSensitiveText, padBox, type Finding, type OcrLine, type RedactionKind } from "./photo-redaction";

/**
 * Job photos. Every upload is:
 * 1. checked to be a real JPEG, PNG or WebP by its content (not its name or the browser's word for it), within size limits;
 * 2. re-encoded as a fresh JPEG at most 1600px: this drops all hidden data (EXIF GPS location, camera serial, editing history);
 * 3. read for text with Tesseract OCR, on this server (no photo is sent anywhere else);
 * 4. stored twice: the clean original, and a copy with phone numbers, email and web addresses, postcodes and number plates
 *    pixelated and blurred. Trades see the blurred copy until they unlock the job.
 * If a photo can't be checked, it's refused rather than stored unchecked.
 */
export const MAX_PHOTOS = MAX_JOB_PHOTOS;
export const MAX_PHOTO_BYTES = MAX_UPLOAD_BYTES;
export const PHOTO_EDGE = 1600;

export type ProcessedPhoto = { original: Buffer; blurred: Buffer; width: number; height: number; redactions: RedactionKind[] };

// One OCR worker per server process, created on first use and reused (loading the model takes about a second).
let worker: Promise<Worker> | null = null;
function ocr() {
  worker ??= createWorker("eng", 1, {
    langPath: path.join(process.cwd(), "node_modules/@tesseract.js-data/eng/4.0.0_best_int"),
    cacheMethod: "none", // read the bundled model; never write a copy into the app folder
    gzip: true,
  }).catch((e) => { worker = null; throw e; });
  return worker;
}

/** Read the text in an image: lines of words with their pixel boxes. */
export async function readText(image: Buffer): Promise<OcrLine[]> {
  const w = await ocr();
  const { data } = await w.recognize(image, {}, { blocks: true, text: false });
  return (data.blocks ?? []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines.map((l) => ({ words: l.words.map((x) => ({ text: x.text, bbox: x.bbox })) }))));
}

/** OCR at the stored size and, for small text, at double size; findings are mapped back to stored-image pixels. */
async function findings(clean: Buffer, width: number, height: number): Promise<Finding[]> {
  const prep = (scale: number) => sharp(clean).resize(Math.round(width * scale), Math.round(height * scale)).greyscale().normalise().png().toBuffer();
  const passes: [number, Buffer][] = [[1, await prep(1)]];
  if (Math.max(width, height) <= 1200) passes.push([2, await prep(2)]);
  const all: Finding[] = [];
  for (const [scale, img] of passes) {
    for (const f of findSensitiveText(await readText(img))) {
      all.push({ ...f, box: { x0: f.box.x0 / scale, y0: f.box.y0 / scale, x1: f.box.x1 / scale, y1: f.box.y1 / scale } });
    }
  }
  return all;
}

/** Pixelate then blur each region, so even large text can't be read back. */
export async function blurRegions(clean: Buffer, width: number, height: number, regions: Finding[]) {
  if (!regions.length) return clean;
  const overlays = await Promise.all(regions.map(async (f) => {
    const b = padBox(f.box, width, height);
    const left = Math.floor(b.x0), top = Math.floor(b.y0);
    const w = Math.max(1, Math.ceil(b.x1) - left), h = Math.max(1, Math.ceil(b.y1) - top);
    // Blocks about a third of the region's height (at least 10px): characters dissolve whatever their size.
    const block = Math.max(10, h / 3);
    const tiny = await sharp(clean).extract({ left, top, width: w, height: h }).resize(Math.max(1, Math.round(w / block)), Math.max(1, Math.round(h / block)), { fit: "fill" }).toBuffer();
    const input = await sharp(tiny).resize(w, h, { fit: "fill", kernel: "nearest" }).blur(Math.max(3, block / 2)).toBuffer();
    return { input, left, top };
  }));
  return sharp(clean).composite(overlays).jpeg({ quality: 82, mozjpeg: true }).toBuffer();
}

/** Validate, clean and redact one uploaded photo. Throws DomainError with a message for the person uploading. */
export async function processPhoto(bytes: Buffer, name = "photo"): Promise<ProcessedPhoto> {
  const { data: clean, width, height } = await cleanImage(bytes, name, PHOTO_EDGE);
  try {
    const found = await findings(clean, width, height);
    const blurred = await blurRegions(clean, width, height, found);
    return { original: clean, blurred, width, height, redactions: [...new Set(found.map((f) => f.kind))] };
  } catch (e) {
    console.error(`[photos] ${name} could not be processed: ${(e as Error).message}`);
    throw new DomainError(`We couldn't check ${name} for contact details, so it wasn't added. Try a different photo`);
  }
}

/** All the photos from a form, checked and processed. Empty file inputs are ignored. */
export async function processUploads(files: FormDataEntryValue[], already = 0): Promise<ProcessedPhoto[]> {
  const list = uploadedFiles(files);
  if (list.length + already > MAX_PHOTOS) throw new DomainError(`You can add up to ${MAX_PHOTOS} photos to a job`);
  const out: ProcessedPhoto[] = [];
  for (const [i, f] of list.entries()) out.push(await processPhoto(Buffer.from(await f.arrayBuffer()), list.length > 1 ? `Photo ${i + 1}` : "The photo"));
  return out;
}
