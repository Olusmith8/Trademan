import "server-only";
import { prisma } from "./prisma";
import { DomainError, audit } from "./domain";
import { MAX_DOCUMENT_IMAGES, MAX_PDF_PAGES } from "./catalog";
import { isPdf, renderPdfPages } from "./pdf-pages";
import { cleanImage, uploadedFiles } from "./images";
import { decryptBytes, documentKey, encryptBytes } from "./encryption";

/**
 * Verification documents (photo ID, insurance certificates, qualifications). Each image (or rendered PDF page) is checked and re-encoded
 * without metadata (lib/images.ts), kept large enough to read (2400px), and encrypted before it reaches the database.
 * Only the trade who uploaded it and admins can open it; each admin view is written to the audit log.
 */
export const DOCUMENT_EDGE = 2400;
export type StoredDocument = { data: Buffer; width: number; height: number };

/**
 * Check, convert and encrypt the files from a verification form. Images: up to MAX_DOCUMENT_IMAGES. With `allowPdf`
 * (insurance), one PDF instead: its first MAX_PDF_PAGES pages become images and the PDF itself is thrown away.
 */
export async function processDocuments(entries: FormDataEntryValue[], opts: { allowPdf?: boolean } = {}): Promise<{ documents: StoredDocument[]; pdfPagesDropped: number }> {
  const files = uploadedFiles(entries);
  const bytes = await Promise.all(files.map(async (f) => Buffer.from(await f.arrayBuffer())));
  const pdfs = bytes.filter(isPdf);
  if (pdfs.length && !opts.allowPdf) throw new DomainError("PDFs can only be used for insurance documents. Upload a JPEG, PNG or WebP photo");
  if (pdfs.length && files.length > 1) throw new DomainError("Upload either one PDF or up to 2 photos, not both");
  if (files.length > MAX_DOCUMENT_IMAGES) throw new DomainError(`Upload up to ${MAX_DOCUMENT_IMAGES} images per document`);
  let key: Buffer;
  try {
    key = documentKey();
  } catch (e) {
    console.error(`[documents] uploads disabled: ${(e as Error).message}`); // a deployment problem: tell the operator, not the trade
    throw new DomainError("Document uploads aren't available right now. Please try again later or contact support@trademanconnect.com");
  }
  let images: { buf: Buffer; name: string }[];
  let pdfPagesDropped = 0;
  if (pdfs.length) {
    const { pages, total } = await renderPdfPages(pdfs[0], "The PDF", MAX_PDF_PAGES, DOCUMENT_EDGE);
    if (!pages.length) throw new DomainError("The PDF has no pages");
    pdfPagesDropped = total - pages.length;
    images = pages.map((buf, i) => ({ buf, name: `Page ${i + 1} of the PDF` }));
  } else {
    images = bytes.map((buf, i) => ({ buf, name: files.length > 1 ? `Image ${i + 1}` : "The image" }));
  }
  const documents: StoredDocument[] = [];
  for (const { buf, name } of images) {
    const img = await cleanImage(buf, name, DOCUMENT_EDGE, 88);
    documents.push({ data: encryptBytes(img.data, key), width: img.width, height: img.height });
  }
  return { documents, pdfPagesDropped };
}

/** The decrypted image if this person may see it (the trade it belongs to, or an admin), else null. */
export async function readDocument(viewer: { id: string; role: string } | null, documentId: string) {
  if (!viewer || documentId.length > 40) return null;
  const d = await prisma.verificationDocument.findUnique({ where: { id: documentId }, select: { data: true, verification: { select: { id: true, tradeId: true, label: true } } } });
  if (!d) return null;
  const owner = viewer.role === "trade" && d.verification.tradeId === viewer.id;
  if (!owner && viewer.role !== "admin") return null;
  if (viewer.role === "admin") await audit(prisma, viewer.id, "verification.document_viewed", d.verification.tradeId, d.verification.label);
  return decryptBytes(Buffer.from(d.data), documentKey());
}
