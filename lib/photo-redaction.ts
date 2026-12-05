/**
 * Finding contact and identifying details in text read from a photo (pure functions, no OCR here: see lib/job-photos.ts).
 * Given the OCR'd words and their boxes, returns the boxes to blur and what was found.
 */

export type Box = { x0: number; y0: number; x1: number; y1: number };
export type OcrWord = { text: string; bbox: Box };
export type OcrLine = { words: OcrWord[] };
export type RedactionKind = "phone" | "email" | "website" | "postcode" | "plate";
export type Finding = { kind: RedactionKind; box: Box; text: string };

export const REDACTION_LABELS: Record<RedactionKind, string> = {
  phone: "phone number",
  email: "email address",
  website: "web address",
  postcode: "postcode",
  plate: "number plate",
};

// OCR often reads digits as look-alike letters; in number-like words, read them back as digits (same length, so offsets hold).
const DIGIT_LOOKALIKES: Record<string, string> = { O: "0", o: "0", D: "0", Q: "0", I: "1", l: "1", "|": "1", i: "1", Z: "2", S: "5", s: "5", B: "8", G: "6", g: "9" };
/** A word that is a number OCR partly misread: at least one real digit, and nearly every character a digit or look-alike. */
const numberish = (w: string) => {
  const chars = w.replace(/[^A-Za-z0-9|]/g, "");
  const digits = chars.match(/\d/g)?.length ?? 0;
  const lookalikes = chars.match(/[OoDQIl|iZSsBGg]/g)?.length ?? 0;
  return chars.length >= 2 && digits >= 1 && digits + lookalikes >= chars.length * 0.8;
};
const asDigits = (w: string) => (numberish(w) ? w.replace(/[OoDQIl|iZSsBGg]/g, (c) => DIGIT_LOOKALIKES[c]) : w);

const PATTERNS: { kind: RedactionKind; re: RegExp; digits?: boolean }[] = [
  { kind: "email", re: /[A-Z0-9._%+-]+\s?@\s?[A-Z0-9-]+(?:\s?\.\s?[A-Z0-9-]+)*\s?\.\s?[A-Z]{2,}/gi },
  { kind: "website", re: /\b(?:https?:\/\/)?(?:www\s?\.\s?)?[A-Z0-9-]{2,}(?:\.[A-Z0-9-]+)*\.(?:co\.uk|org\.uk|com|uk|net|org|biz|info)\b/gi },
  // UK numbers: 07700 900123, 0161 496 0000, +44 (0)20 7946 0000, with spaces, dashes or dots.
  { kind: "phone", re: /(?:\+?\s?44\s?(?:\(0\)\s?)?|\b0)\d(?:[\s.\-]?\d){8,9}\b/g, digits: true },
  // Any other run of 9+ digits (an unusual phone format): blur it anyway.
  { kind: "phone", re: /\b\d(?:[\s.\-]?\d){8,13}\b/g, digits: true },
  { kind: "postcode", re: /\b[A-Z]{1,2}[0-9][A-Z0-9]?\s?[0-9][A-Z]{2}\b/g },
  // Number plates: current (AB12 CDE), prefix (A123 BCD) and suffix (ABC 123D) formats.
  { kind: "plate", re: /\b[A-Z]{2}[0-9]{2}\s?[A-Z]{3}\b/g },
  { kind: "plate", re: /\b[A-Z][0-9]{1,3}\s?[A-Z]{3}\b/g },
  { kind: "plate", re: /\b[A-Z]{3}\s?[0-9]{1,3}[A-Z]\b/g },
];

/** Joins a line's words with single spaces, remembering where each word starts and ends in the joined text. */
function joinLine(words: OcrWord[], map: (w: string) => string) {
  let text = "";
  const spans: { start: number; end: number }[] = [];
  for (const w of words) {
    if (text) text += " ";
    const t = map(w.text);
    spans.push({ start: text.length, end: text.length + t.length });
    text += t;
  }
  return { text, spans };
}

const union = (boxes: Box[]): Box => ({
  x0: Math.min(...boxes.map((b) => b.x0)), y0: Math.min(...boxes.map((b) => b.y0)),
  x1: Math.max(...boxes.map((b) => b.x1)), y1: Math.max(...boxes.map((b) => b.y1)),
});

/** Everything in the OCR'd lines that looks like contact or identifying details. Errs on the side of blurring. */
export function findSensitiveText(lines: OcrLine[]): Finding[] {
  const found: Finding[] = [];
  for (const line of lines) {
    const words = line.words.filter((w) => w.text.trim());
    if (!words.length) continue;
    const raw = joinLine(words, (w) => w);
    const digits = joinLine(words, asDigits);
    const upper = joinLine(words, (w) => asPlateText(w.toUpperCase()));
    for (const p of PATTERNS) {
      const src = p.digits ? digits : p.kind === "postcode" || p.kind === "plate" ? upper : raw;
      for (const m of src.text.matchAll(p.re)) {
        const start = m.index!, end = start + m[0].length;
        const hit = words.filter((_, i) => src.spans[i].end > start && src.spans[i].start < end);
        if (hit.length) found.push({ kind: p.kind, box: union(hit.map((w) => w.bbox)), text: m[0] });
      }
    }
    // A lone "@" word or one containing "@" with a dot after it is an email even if OCR mangled the rest.
    words.forEach((w, i) => {
      if (/\S@\S|^@$/.test(w.text) && !found.some((f) => f.kind === "email" && overlaps(f.box, w.bbox))) {
        found.push({ kind: "email", box: union(words.slice(Math.max(0, i - 1), i + 2).map((x) => x.bbox)), text: w.text });
      }
    });
  }
  return dedupe(found);
}

// Plates and postcodes mix letters and digits; only fix characters OCR commonly confuses (no length change).
const asPlateText = (w: string) => w.replace(/[^A-Z0-9 ]/g, "");

const overlaps = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

function dedupe(list: Finding[]) {
  const out: Finding[] = [];
  for (const f of list) if (!out.some((o) => o.box.x0 === f.box.x0 && o.box.y0 === f.box.y0 && o.box.x1 === f.box.x1 && o.box.y1 === f.box.y1)) out.push(f);
  return out;
}

/** Grow a box by a margin (so ascenders and neighbouring characters are covered) and keep it inside the image. */
export function padBox(b: Box, width: number, height: number): Box {
  const pad = Math.max(6, Math.round((b.y1 - b.y0) * 0.35));
  return { x0: Math.max(0, b.x0 - pad), y0: Math.max(0, b.y0 - pad), x1: Math.min(width, b.x1 + pad), y1: Math.min(height, b.y1 + pad) };
}
