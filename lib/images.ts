import "server-only";
import sharp, { type Metadata } from "sharp";
import { DomainError } from "./domain";

/**
 * Upload checks shared by job photos and verification documents (OWASP File Upload cheat sheet):
 * the type comes from the bytes (JPEG, PNG or WebP only, so no SVG scripts), sizes are capped, and the image is
 * decoded and written out as a brand-new JPEG, so EXIF/GPS data and anything hidden in the file are dropped.
 */
export const MAX_UPLOAD_BYTES = 6 * 1024 * 1024;
const ACCEPTED = new Set(["jpeg", "png", "webp"]);
const PIXELS = 50_000_000;

export const uploadedFiles = (entries: FormDataEntryValue[]) =>
  entries.filter((f): f is File => typeof f === "object" && "arrayBuffer" in f && f.size > 0);

/** Validate and re-encode one image. Throws DomainError with a message for the person uploading. */
export async function cleanImage(bytes: Buffer, name: string, edge: number, quality = 85) {
  if (!bytes.length) throw new DomainError(`${name} is empty`);
  if (bytes.length > MAX_UPLOAD_BYTES) throw new DomainError(`${name} is too large (the limit is ${MAX_UPLOAD_BYTES / 1024 / 1024} MB)`);
  let meta: Metadata;
  try {
    meta = await sharp(bytes, { limitInputPixels: PIXELS }).metadata();
  } catch {
    throw new DomainError(`${name} isn't an image we can read. Use a JPEG, PNG or WebP photo`);
  }
  if (!meta.format || !ACCEPTED.has(meta.format)) throw new DomainError(`${name} isn't a JPEG, PNG or WebP photo`);
  try {
    // rotate() applies the camera's orientation before the metadata is dropped; sharp keeps no metadata unless asked.
    const { data, info } = await sharp(bytes, { limitInputPixels: PIXELS, pages: 1 })
      .rotate().resize(edge, edge, { fit: "inside", withoutEnlargement: true }).flatten({ background: "#ffffff" })
      .jpeg({ quality, mozjpeg: true }).toBuffer({ resolveWithObject: true });
    return { data, width: info.width, height: info.height };
  } catch (e) {
    console.error(`[images] ${name} could not be read: ${(e as Error).message}`);
    throw new DomainError(`We couldn't read ${name}. Try a different photo`);
  }
}
