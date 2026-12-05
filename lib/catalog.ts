export const CATEGORIES = [
  { slug: "plumber", name: "Plumber", icon: "🔧" },
  { slug: "electrician", name: "Electrician", icon: "⚡" },
  { slug: "builder", name: "Builder", icon: "🧱" },
  { slug: "roofer", name: "Roofer", icon: "🏠" },
  { slug: "heating-engineer", name: "Heating & Gas Engineer", icon: "🔥" },
  { slug: "carpenter", name: "Carpenter & Joiner", icon: "🪚" },
  { slug: "painter", name: "Painter & Decorator", icon: "🎨" },
  { slug: "plasterer", name: "Plasterer", icon: "🪣" },
  { slug: "tiler", name: "Tiler", icon: "🔲" },
  { slug: "landscaper", name: "Landscaper & Gardener", icon: "🌿" },
  { slug: "kitchen-fitter", name: "Kitchen Fitter", icon: "🍳" },
  { slug: "locksmith", name: "Locksmith", icon: "🔑" },
  { slug: "cleaner", name: "Cleaner", icon: "🧹" },
] as const;

export type CategorySlug = (typeof CATEGORIES)[number]["slug"];

export const categoryName = (slug: string) =>
  CATEGORIES.find((c) => c.slug === slug)?.name ?? slug;
export const categoryIcon = (slug: string) =>
  CATEGORIES.find((c) => c.slug === slug)?.icon ?? "🛠️";

export const BUDGETS = [
  { key: "under-500", label: "Under £500" },
  { key: "500-2k", label: "£500 – £2,000" },
  { key: "2k-5k", label: "£2,000 – £5,000" },
  { key: "5k-15k", label: "£5,000 – £15,000" },
  { key: "15k-plus", label: "£15,000+" },
  { key: "unsure", label: "Not sure yet" },
];
export const TIMINGS = [
  { key: "urgent", label: "Urgent (within 48 hours)" },
  { key: "2-weeks", label: "Within 2 weeks" },
  { key: "1-month", label: "Within a month" },
  { key: "flexible", label: "Flexible / planning" },
];
export const PROPERTY_TYPES = [
  { key: "house", label: "House" },
  { key: "flat", label: "Flat / apartment" },
  { key: "bungalow", label: "Bungalow" },
  { key: "commercial", label: "Commercial" },
];

export const label = (list: { key: string; label: string }[], key: string) =>
  list.find((i) => i.key === key)?.label ?? key;

/** Lead rules */
/** Flat price a tradesperson pays to unlock a job (contact details + ability to quote). */
export const UNLOCK_PRICE_PENCE = 250;
export const unlockPriceLabel = "£2.50";
/** Once this many trades have unlocked a job it leaves the lead feed for good. Only unlocked trades can quote. */
export const MAX_UNLOCKS_PER_JOB = 2;
/** Photos per job (see lib/job-photos.ts). */
export const MAX_JOB_PHOTOS = 6;
export const MAX_QUOTES_PER_JOB = MAX_UNLOCKS_PER_JOB;
/** Unlock fee refunded if the homeowner neither replies nor decides within this many days. */
export const STALE_UNLOCK_DAYS = 7;
/** How long an unfinished checkout holds a slot. Matches Stripe's minimum Checkout Session lifetime. */
export const CHECKOUT_HOLD_MINUTES = 30;
/** A trade-marked completion is confirmed automatically if the homeowner neither confirms nor disputes it in this time. */
export const COMPLETION_CONFIRM_DAYS = 7;

export const leadIsAvailable = (consumedUnlocks: number) => consumedUnlocks < MAX_UNLOCKS_PER_JOB;

/**
 * Specialist skills within each trade. Trades tick the ones they do; homeowners can pick one when posting.
 * Stored as "<trade>:<skill>" (e.g. "plumber:leaks"), so a skill always belongs to exactly one trade.
 */
const S = (trade: string, list: [string, string][]) => list.map(([k, label]) => ({ key: `${trade}:${k}`, label }));
export const SKILLS: Record<string, { key: string; label: string }[]> = {
  plumber: S("plumber", [["leaks", "Leaks & burst pipes"], ["taps-toilets", "Taps, toilets & sinks"], ["bathroom", "Bathroom installation"], ["drains", "Blocked drains"], ["appliances", "Washing machine & dishwasher plumbing"], ["water-pressure", "Water pressure & pumps"]]),
  electrician: S("electrician", [["rewire", "Rewiring"], ["consumer-unit", "Fuse box / consumer unit"], ["sockets-lighting", "Sockets, switches & lighting"], ["ev-charger", "EV charger installation"], ["eicr", "Safety certificates (EICR)"], ["fault-finding", "Fault finding & tripping power"]]),
  builder: S("builder", [["extension", "Extensions"], ["loft", "Loft conversions"], ["walls", "Knocking through & structural walls"], ["brickwork", "Brickwork & repointing"], ["groundworks", "Foundations & groundworks"], ["renovation", "Full renovations"]]),
  roofer: S("roofer", [["repair", "Roof repairs & leaks"], ["flat-roof", "Flat roofs"], ["new-roof", "New or re-roofs"], ["gutters", "Gutters, fascias & soffits"], ["chimney", "Chimney work"]]),
  "heating-engineer": S("heating-engineer", [["boiler-repair", "Boiler repair"], ["boiler-install", "New boiler installation"], ["boiler-service", "Boiler servicing"], ["gas-safety", "Gas safety certificates"], ["radiators", "Radiators & central heating"], ["heat-pump", "Heat pumps"], ["underfloor", "Underfloor heating"]]),
  carpenter: S("carpenter", [["doors", "Doors & door hanging"], ["fitted-furniture", "Fitted wardrobes & shelving"], ["flooring", "Wooden flooring"], ["stairs", "Stairs & banisters"], ["windows", "Windows & frames"], ["decking", "Decking & outdoor timber"]]),
  painter: S("painter", [["interior", "Interior painting"], ["exterior", "Exterior painting"], ["wallpaper", "Wallpapering"], ["woodwork", "Woodwork & doors"], ["commercial", "Commercial premises"]]),
  plasterer: S("plasterer", [["skim", "Skimming"], ["full-plaster", "Full replastering"], ["patch", "Patch repairs & cracks"], ["rendering", "External rendering"], ["artex", "Artex removal & ceilings"]]),
  tiler: S("tiler", [["bathroom", "Bathroom tiling"], ["kitchen", "Kitchen splashbacks"], ["floor", "Floor tiling"], ["regrout", "Regrouting & repairs"], ["outdoor", "Outdoor & patio tiles"]]),
  landscaper: S("landscaper", [["garden-maintenance", "Garden maintenance"], ["patio", "Patios & paving"], ["fencing", "Fencing & gates"], ["turf", "Lawns & turfing"], ["trees", "Tree & hedge cutting"], ["design", "Garden design"]]),
  "kitchen-fitter": S("kitchen-fitter", [["full-kitchen", "Full kitchen fitting"], ["worktops", "Worktops"], ["doors-refresh", "Cabinet doors & refresh"], ["appliances", "Appliance fitting"]]),
  locksmith: S("locksmith", [["lockout", "Emergency lockouts"], ["lock-change", "Lock changes & upgrades"], ["upvc", "uPVC door & window locks"], ["safes", "Safes"]]),
  cleaner: S("cleaner", [["regular", "Regular home cleaning"], ["deep", "Deep cleaning"], ["end-of-tenancy", "End of tenancy cleaning"], ["carpet", "Carpet & upholstery cleaning"], ["windows", "Window cleaning"], ["after-builders", "After-builders cleaning"]]),
};
export const skillLabel = (key: string) => SKILLS[key.split(":")[0]]?.find((s) => s.key === key)?.label ?? key;
export const isSkillOf = (key: string, trade: string) => key.startsWith(`${trade}:`) && !!SKILLS[trade]?.some((s) => s.key === key);

/**
 * Skill-first matching: when a job names a skill and at least SKILL_FIRST_MIN trades with that skill cover the area,
 * only they see it for SKILL_FIRST_HOURS; after that, everyone in the trade does. With fewer skilled trades nearby
 * it goes to the whole trade straight away, so no homeowner waits for quotes because of a narrow pool.
 */
export const SKILL_FIRST_MIN = 3;
export const SKILL_FIRST_HOURS = 24;

/** Photo ID documents we accept for verification. */
export const ID_TYPES = [
  { key: "passport", label: "Passport" },
  { key: "driving_licence", label: "UK photocard driving licence" },
  { key: "national_id", label: "National identity card" },
  { key: "residence_permit", label: "Biometric residence permit or card" },
] as const;
export const idTypeLabel = (k?: string | null) => ID_TYPES.find((t) => t.key === k)?.label;
/** Images per verification item (e.g. both sides of a card, or two pages of a policy schedule). */
export const MAX_DOCUMENT_IMAGES = 2;
/** Insurance can be one PDF instead; we keep pictures of its first pages (certificate and schedule are usually there). */
export const MAX_PDF_PAGES = 4;
/** Vercel refuses any request body over 4.5 MB, so a PDF (sent as-is) must fit under that with the rest of the form. */
export const MAX_PDF_MB = 4;
/** Document images are deleted this long after an admin approves or rejects them; the record of the check stays. */
export const DOCUMENT_RETENTION_DAYS = 30;
