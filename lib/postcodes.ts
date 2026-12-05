import { DISTRICT_DATA } from "./postcode-districts";

/**
 * Postcode location at district level (the outward code: "M14", "SW11", "EC1A"), from Ordnance Survey Code-Point
 * Open (see scripts/build-postcode-districts.mjs). Each district's centre is the average position of its postcodes,
 * accurate to about a mile or two. Covers Great Britain; Northern Ireland (BT) isn't in Code-Point Open.
 *
 * Positions are British National Grid kilometres, so distance is straight-line Pythagoras.
 */
const DISTRICTS = new Map<string, [number, number]>(
  DISTRICT_DATA.split(" ").map((entry) => {
    const [d, e, n] = entry.split(":");
    return [d, [Number(e), Number(n)]];
  }),
);

/** Full UK postcode: outward code (area letters, district digits, optional letter/digit) then inward code (digit + 2 letters). */
const FULL = /^([A-Z]{1,2}[0-9][A-Z0-9]?)([0-9][A-Z]{2})$/;
const OUTWARD = /^[A-Z]{1,2}[0-9][A-Z0-9]?$/;

const squash = (pc: string) => (pc ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");

/** "m146hg" → "M14 6HG"; a bare district ("sw11") → "SW11". Anything else is returned upper-cased and trimmed. */
export function normalisePostcode(pc: string) {
  const s = squash(pc);
  const m = s.match(FULL);
  if (m) return `${m[1]} ${m[2]}`;
  return OUTWARD.test(s) ? s : (pc ?? "").toUpperCase().replace(/\s+/g, " ").trim();
}

/** Outward code only, e.g. "M1 4BT" → "M1". Shown to trades before they unlock a job, and used for location. */
export function outwardCode(pc: string) {
  const s = squash(pc);
  const m = s.match(FULL);
  if (m) return m[1];
  return OUTWARD.test(s) ? s : "";
}

/** Area letters, e.g. "SW11 2AA" → "SW". */
export function postcodeArea(pc: string) {
  return outwardCode(pc).match(/^[A-Z]+/)?.[0] ?? "";
}

/** A well-formed full postcode, or a bare district, in a district that exists in Great Britain. */
export function isKnownPostcode(pc: string) {
  const d = outwardCode(pc);
  return !!d && DISTRICTS.has(d);
}

export const districtCount = DISTRICTS.size;

/** Straight-line miles between two postcodes' districts, to one decimal place; null if either is unknown.
 *  Postcodes in the same district are treated as 1 mile apart (we don't know where in the district they are). */
export function distanceMiles(a: string, b: string): number | null {
  const da = outwardCode(a), db = outwardCode(b);
  const pa = DISTRICTS.get(da), pb = DISTRICTS.get(db);
  if (!pa || !pb) return null;
  if (da === db) return 1;
  const km = Math.hypot(pa[0] - pb[0], pa[1] - pb[1]);
  return Math.max(1, Math.round((km / 1.609344) * 10) / 10);
}
