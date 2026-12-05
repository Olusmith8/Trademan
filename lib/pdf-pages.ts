import "server-only";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createCanvas } from "@napi-rs/canvas";
import { DomainError } from "./domain";
import { MAX_PDF_MB } from "./catalog";

/**
 * Turn a PDF into page images with Mozilla PDF.js. We never store or serve the PDF itself: only pictures of its pages,
 * which then go through the normal image checks. Anything a PDF can carry beyond what's drawn on the page (JavaScript,
 * forms, attachments, links, launch actions) is left behind. PDF.js 6 never evaluates code from a PDF; we also turn off
 * system and web fonts and XFA forms, so it only reads the bytes it's given.
 */
const root = path.join(process.cwd(), "node_modules/pdfjs-dist");
export const MAX_PDF_BYTES = MAX_PDF_MB * 1024 * 1024;
const RENDER_TIMEOUT_MS = 20_000;

export const isPdf = (b: Buffer) => b.subarray(0, 1024).includes(Buffer.from("%PDF-"));

async function pdfjs() {
  const lib = await import("pdfjs-dist/legacy/build/pdf.mjs");
  lib.GlobalWorkerOptions.workerSrc = pathToFileURL(path.join(root, "legacy/build/pdf.worker.mjs")).href;
  return lib;
}

const withTimeout = <T,>(p: Promise<T>, ms: number) =>
  Promise.race([p, new Promise<never>((_, rej) => setTimeout(() => rej(new Error("timed out")), ms))]);

/** Render the first `maxPages` pages as PNGs, longest side `edge` px. Returns the images and the PDF's page count. */
export async function renderPdfPages(bytes: Buffer, name: string, maxPages: number, edge: number) {
  if (bytes.length > MAX_PDF_BYTES) throw new DomainError(`${name} is too large (the limit for a PDF is ${MAX_PDF_BYTES / 1024 / 1024} MB)`);
  const lib = await pdfjs();
  const task = lib.getDocument({
    data: new Uint8Array(bytes),
    enableXfa: false,
    disableFontFace: true,
    useSystemFonts: false,
    disableAutoFetch: true,
    disableStream: true,
    standardFontDataUrl: path.join(root, "standard_fonts") + "/",
    cMapUrl: path.join(root, "cmaps") + "/",
    cMapPacked: true,
    verbosity: 0,
  });
  let doc: Awaited<typeof task.promise>;
  try {
    doc = await withTimeout(task.promise, RENDER_TIMEOUT_MS);
  } catch (e) {
    void task.destroy();
    const n = (e as Error).name;
    if (n === "PasswordException") throw new DomainError(`${name} is password-protected. Upload a copy without a password, or a photo of the certificate`);
    throw new DomainError(`${name} isn't a PDF we can read. Try saving it again, or upload a photo of the certificate`);
  }
  try {
    const pages: Buffer[] = [];
    for (let i = 1; i <= Math.min(doc.numPages, maxPages); i++) {
      const page = await doc.getPage(i);
      const base = page.getViewport({ scale: 1 });
      const scale = Math.min(4, edge / Math.max(base.width, base.height));
      const viewport = page.getViewport({ scale });
      const canvas = createCanvas(Math.max(1, Math.round(viewport.width)), Math.max(1, Math.round(viewport.height)));
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      // PDF.js accepts the Node canvas; its types expect the DOM one.
      await withTimeout(page.render({ canvas: canvas as never, canvasContext: ctx as never, viewport }).promise, RENDER_TIMEOUT_MS);
      pages.push(canvas.toBuffer("image/png"));
      page.cleanup();
    }
    return { pages, total: doc.numPages };
  } catch (e) {
    if (e instanceof DomainError) throw e;
    console.error(`[pdf] ${name} could not be rendered: ${(e as Error).message}`);
    throw new DomainError(`We couldn't read ${name}. Try saving it again, or upload a photo of the certificate`);
  } finally {
    await task.destroy(); // ends the document and its worker
  }
}
