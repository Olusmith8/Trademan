import type { Database, TradeProfile, User, VerificationItem } from "./seed-types";

const daysAgo = (d: number, h = 0) => new Date(Date.now() - d * 864e5 - h * 36e5).toISOString();
const daysAhead = (d: number) => new Date(Date.now() + d * 864e5).toISOString().slice(0, 10);

function v(kind: VerificationItem["kind"], label: string, status: VerificationItem["status"], extra: Partial<VerificationItem> = {}): VerificationItem {
  return { id: `v_${Math.random().toString(36).slice(2, 9)}`, kind, label, status, submittedAt: status === "missing" ? undefined : daysAgo(20), ...extra };
}

/** Demo data. Password hashes are passed in (hashing is async); see prisma/seed.ts. */
export function seedDatabase(hashes: { demo: string; admin: string }): Database {
  const pw = hashes.demo;
  const user = (id: string, role: User["role"], name: string, email: string, postcode: string, ago: number, phone?: string): User => ({
    id, role, name, email, postcode, phone, passwordHash: pw, status: "active", createdAt: daysAgo(ago),
  });

  const users: User[] = [
    { ...user("u_admin", "admin", "Ops Admin", "admin@trademanconnect.com", "EC1A 1BB", 400), passwordHash: hashes.admin },
    user("u_sarah", "homeowner", "Sarah Mitchell", "sarah@example.com", "M1 4BT", 60, "07700 900111"),
    user("u_james", "homeowner", "James Okoro", "james@example.com", "SW11 2AA", 45, "07700 900222"),
    user("u_priya", "homeowner", "Priya Shah", "priya@example.com", "LS6 1AB", 30, "07700 900333"),
    user("u_tom", "homeowner", "Tom Becker", "tom@example.com", "BS3 4QP", 12, "07700 900444"),
    user("u_dave", "trade", "Dave Collins", "dave@collinselectrical.co.uk", "M4 5JD", 300, "07700 900555"),
    user("u_maria", "trade", "Maria Lopez", "maria@flowplumbing.co.uk", "M14 6HG", 250, "07700 900666"),
    user("u_kwame", "trade", "Kwame Asante", "kwame@asantebuild.co.uk", "SE15 3PL", 500, "07700 900777"),
    user("u_ellie", "trade", "Ellie Watson", "ellie@brushandroller.co.uk", "SW4 7TT", 180, "07700 900888"),
    user("u_raj", "trade", "Raj Patel", "raj@patelheating.co.uk", "LS8 2DE", 400, "07700 900999"),
    user("u_ben", "trade", "Ben Hughes", "ben@hughesroofing.co.uk", "BS5 6XX", 220, "07700 901000"),
    user("u_sophie", "trade", "Sophie Turner", "sophie@greenspaces.co.uk", "M20 3AB", 90, "07700 901111"),
    user("u_liam", "trade", "Liam O'Brien", "liam@obrienjoinery.co.uk", "SW9 8RR", 30, "07700 901222"),
  ];

  const ins = (status: VerificationItem["status"], expiresInDays = 200) =>
    v("insurance", "Public liability insurance (£2m)", status, { reference: "PL-" + Math.floor(Math.random() * 1e6), expiresAt: daysAhead(expiresInDays) });

  const trade = (p: Partial<TradeProfile> & Pick<TradeProfile, "userId" | "businessName" | "trades" | "postcode">): TradeProfile => ({
    bio: "", radiusMiles: 15, yearsExperience: 5, responseHours: 4, verifications: [], ...p,
  });

  const trades: TradeProfile[] = [
    trade({ userId: "u_dave", skills: ["electrician:rewire", "electrician:consumer-unit", "electrician:sockets-lighting", "electrician:ev-charger", "electrician:eicr"], businessName: "Collins Electrical Ltd", trades: ["electrician"], postcode: "M4 5JD", radiusMiles: 20, yearsExperience: 14, dayRate: 280, responseHours: 2,
      bio: "NICEIC-approved domestic electrician covering Greater Manchester. Rewires, consumer units, EV chargers and fault finding. Fixed-price quotes, all work certified.",
      verifications: [v("id", "Photo ID", "approved"), ins("approved", 240), v("qualification", "NICEIC Approved Contractor", "approved", { reference: "NIC-448812" })] }),
    trade({ userId: "u_maria", skills: ["plumber:leaks", "plumber:taps-toilets", "plumber:bathroom", "tiler:bathroom", "tiler:floor"], businessName: "Flow Plumbing & Bathrooms", trades: ["plumber", "tiler"], postcode: "M14 6HG", radiusMiles: 15, yearsExperience: 9, dayRate: 240, responseHours: 3,
      bio: "Bathroom installs from design to final tile. Leaks, taps, toilets and full refits. Clean, punctual and fully insured.",
      verifications: [v("id", "Photo ID", "approved"), ins("approved", 120)] }),
    trade({ userId: "u_kwame", skills: ["builder:extension", "builder:walls", "builder:renovation", "plasterer:full-plaster", "kitchen-fitter:full-kitchen"], businessName: "Asante Build & Renovate", trades: ["builder", "plasterer", "kitchen-fitter"], postcode: "SE15 3PL", radiusMiles: 12, yearsExperience: 20, dayRate: 320, responseHours: 6,
      bio: "Extensions, loft conversions and full renovations across South London. FMB member. We project-manage every trade so you deal with one person.",
      verifications: [v("id", "Photo ID", "approved"), ins("approved", 300), v("qualification", "Federation of Master Builders", "approved", { reference: "FMB-20931" })] }),
    trade({ userId: "u_ellie", skills: ["painter:interior", "painter:exterior", "painter:wallpaper", "painter:woodwork", "plasterer:patch"], businessName: "Brush & Roller Decorating", trades: ["painter", "plasterer"], postcode: "SW4 7TT", radiusMiles: 10, yearsExperience: 7, dayRate: 200, responseHours: 1,
      bio: "Interior and exterior decorating with a dust-free sanding system. Period properties a speciality.",
      verifications: [v("id", "Photo ID", "approved"), ins("approved", -5)] }), // expired insurance
    trade({ userId: "u_raj", skills: ["heating-engineer:boiler-repair", "heating-engineer:boiler-install", "heating-engineer:boiler-service", "heating-engineer:gas-safety", "plumber:leaks"], businessName: "Patel Heating Services", trades: ["heating-engineer", "plumber"], postcode: "LS8 2DE", radiusMiles: 25, yearsExperience: 16, dayRate: 260, responseHours: 2,
      bio: "Gas Safe registered. Boiler installs, servicing, power flushing and heat pumps across Leeds and West Yorkshire.",
      verifications: [v("id", "Photo ID", "approved"), ins("approved", 180), v("qualification", "Gas Safe Register", "approved", { reference: "GS-559201", expiresAt: daysAhead(150) })] }),
    trade({ userId: "u_ben", skills: ["roofer:repair", "roofer:flat-roof", "roofer:gutters"], businessName: "Hughes Roofing", trades: ["roofer"], postcode: "BS5 6XX", radiusMiles: 20, yearsExperience: 11, dayRate: 300, responseHours: 5,
      bio: "Slate and tile roofs, flat roofs (EPDM/GRP), chimneys, guttering. 10-year guarantee on new roofs.",
      verifications: [v("id", "Photo ID", "approved"), ins("pending", 365)] }),
    trade({ userId: "u_sophie", skills: ["landscaper:garden-maintenance", "landscaper:patio", "landscaper:fencing", "landscaper:turf"], businessName: "Green Spaces Landscaping", trades: ["landscaper"], postcode: "M20 3AB", radiusMiles: 15, yearsExperience: 4, dayRate: 220, responseHours: 8,
      bio: "Garden design, patios, decking, fencing and turfing across South Manchester.",
      verifications: [v("id", "Photo ID", "pending"), ins("pending", 330)] }),
    trade({ userId: "u_liam", skills: ["carpenter:doors", "carpenter:fitted-furniture", "carpenter:stairs", "kitchen-fitter:worktops"], businessName: "O'Brien Joinery", trades: ["carpenter", "kitchen-fitter"], postcode: "SW9 8RR", radiusMiles: 10, yearsExperience: 8, dayRate: 250, responseHours: 4,
      bio: "Bespoke fitted wardrobes, kitchens, staircases and doors. City & Guilds qualified joiner.",
      verifications: [v("id", "Photo ID", "pending"), v("insurance", "Public liability insurance (£2m)", "missing"), v("qualification", "City & Guilds Level 3 Carpentry", "pending", { reference: "CG-77310" })] }),
  ];

  const db: Database = { unlocks: [], users, trades, jobs: [], quotes: [], threads: [], messages: [], reviews: [], disputes: [], notifications: [], audit: [] };

  // ---- Jobs in every lifecycle state ----
  db.jobs.push(
    { id: "j_1001", skill: "electrician:consumer-unit", homeownerId: "u_sarah", title: "Replace consumer unit and add 4 sockets", category: "electrician", postcode: "M1 4BT",
      description: "Old fuse box (1980s) needs replacing with a modern consumer unit with RCD protection. Also want 4 extra double sockets in the living room and kitchen. Two-bed terraced house.",
      budget: "500-2k", timing: "2-weeks", propertyType: "house", status: "shortlisting", createdAt: daysAgo(3), updatedAt: daysAgo(1) },
    { id: "j_1002", skill: "plumber:bathroom", homeownerId: "u_sarah", title: "Full bathroom refit", category: "plumber", postcode: "M1 4BT",
      description: "Remove existing suite and tiles. Fit new walk-in shower, vanity unit, toilet and heated towel rail. Floor-to-ceiling tiling. Room is approx 2.2m x 1.8m.",
      budget: "5k-15k", timing: "1-month", propertyType: "house", status: "open", createdAt: daysAgo(0, 5), updatedAt: daysAgo(0, 5) },
    { id: "j_1003", skill: "builder:extension", homeownerId: "u_james", title: "Single-storey rear kitchen extension", category: "builder", postcode: "SW11 2AA",
      description: "Planning approved for a 4m x 6m rear extension with bi-fold doors and roof lanterns. Need a builder to quote for shell and first fix. Drawings available.",
      budget: "15k-plus", timing: "flexible", propertyType: "house", status: "hired", hiredTradeId: "u_kwame", createdAt: daysAgo(21), updatedAt: daysAgo(10) },
    { id: "j_1004", skill: "painter:interior", homeownerId: "u_james", title: "Repaint hallway, stairs and landing", category: "painter", postcode: "SW11 2AA",
      description: "Victorian terrace hallway with high ceilings. Walls, ceiling, skirting and spindles. Some cracks need filling.",
      budget: "500-2k", timing: "1-month", propertyType: "house", status: "completed", hiredTradeId: "u_ellie", createdAt: daysAgo(40), updatedAt: daysAgo(15), completedAt: daysAgo(15) },
    { id: "j_1005", skill: "heating-engineer:boiler-install", homeownerId: "u_priya", title: "Boiler replacement – combi", category: "heating-engineer", postcode: "LS6 1AB",
      description: "15-year-old Baxi boiler keeps losing pressure. Want a quote to replace with an A-rated combi boiler, ideally with a smart thermostat.",
      budget: "2k-5k", timing: "urgent", propertyType: "flat", status: "completed", hiredTradeId: "u_raj", createdAt: daysAgo(28), updatedAt: daysAgo(20), completedAt: daysAgo(20) },
    { id: "j_1006", skill: "roofer:flat-roof", homeownerId: "u_tom", title: "Fix leaking flat roof on garage", category: "roofer", postcode: "BS3 4QP",
      description: "Felt roof on detached garage leaking in two places. Approx 18 sq m. Open to full replacement with EPDM if better value.",
      budget: "2k-5k", timing: "2-weeks", propertyType: "house", status: "hired", hiredTradeId: "u_ben", createdAt: daysAgo(9), updatedAt: daysAgo(4) },
    { id: "j_1007", homeownerId: "u_priya", title: "URGENT cheap job – cash only, no questions", category: "locksmith", postcode: "LS6 1AB",
      description: "Need someone to open a door at a property, pay cash only. Contact me on WhatsApp 07911 123456.",
      budget: "under-500", timing: "urgent", propertyType: "flat", status: "removed", removedReason: "Suspicious request – possible unauthorised entry", createdAt: daysAgo(6), updatedAt: daysAgo(5) },
    { id: "j_1008", skill: "landscaper:patio", homeownerId: "u_tom", title: "New patio and garden fence", category: "landscaper", postcode: "BS3 4QP",
      description: "Around 25 sq m sandstone patio and replace 12m of fence panels.", budget: "2k-5k", timing: "flexible", propertyType: "house",
      status: "cancelled", createdAt: daysAgo(14), updatedAt: daysAgo(11) },
  );

  // Historical completed jobs backing older reviews (reviews must belong to a real completed job).
  const hist = (id: string, homeownerId: string, tradeId: string, category: string, title: string, ago: number) =>
    db.jobs.push({ id, homeownerId, title, category, postcode: users.find((u) => u.id === homeownerId)!.postcode, description: title + " — completed via TrademanConnect.",
      budget: "2k-5k", timing: "flexible", propertyType: "house", status: "completed", hiredTradeId: tradeId, createdAt: daysAgo(ago + 20), updatedAt: daysAgo(ago), completedAt: daysAgo(ago) });
  hist("seed_hist_1", "u_tom", "u_dave", "electrician", "Full house rewire", 71);
  hist("seed_hist_2", "u_priya", "u_dave", "electrician", "EV charger installation", 111);
  hist("seed_hist_3", "u_sarah", "u_maria", "plumber", "Trace and fix hidden leak", 91);
  hist("seed_hist_4", "u_james", "u_kwame", "builder", "Loft conversion", 201);
  hist("seed_hist_5", "u_tom", "u_ben", "roofer", "Chimney flashing repair", 151);

  // Every quote is preceded by a paid £2.50 unlock (demo provider in seed data).
  const q = (id: string, jobId: string, tradeId: string, lo: number, hi: number, days: number, status: any, ago: number, message: string) => {
    db.unlocks.push({ id: `ul_${id}`, jobId, tradeId, amountPence: 250, status: "paid", provider: "demo", paymentRef: `demo_ul_${id}`, createdAt: daysAgo(ago, 1), paidAt: daysAgo(ago, 1) });
    db.quotes.push({ id, jobId, tradeId, priceLow: lo, priceHigh: hi, durationDays: days, earliestStart: daysAhead(5), status, createdAt: daysAgo(ago), message });
  };

  q("q_1", "j_1001", "u_dave", 650, 850, 1, "submitted", 2, "Hi Sarah, I can fit an 18th-edition Hager consumer unit with full RCBO protection and add the 4 doubles. Price includes EICR certificate and Building Control notification.");
  q("q_2", "j_1003", "u_kwame", 38000, 44000, 42, "hired", 18, "We've built over 60 extensions in SW London. Quote covers groundworks, shell, roof and first fix. Happy to walk through the drawings on site.");
  q("q_3", "j_1004", "u_ellie", 900, 1100, 4, "hired", 38, "Lovely period hallway. Price includes filling, lining paper where needed, two coats throughout and gloss on woodwork.");
  q("q_4", "j_1005", "u_raj", 2400, 2800, 1, "hired", 27, "Worcester Bosch 30i with 10-year warranty and Hive thermostat. Can fit within 48 hours.");
  q("q_5", "j_1006", "u_ben", 1600, 2100, 2, "hired", 8, "I'd recommend full EPDM replacement – it carries a 20-year guarantee and is barely more than patching felt twice.");

  // ---- Conversations ----
  const thread = (id: string, jobId: string, homeownerId: string, tradeId: string, ago: number) =>
    db.threads.push({ id, jobId, homeownerId, tradeId, createdAt: daysAgo(ago) });
  const msg = (threadId: string, senderId: string, body: string, ago: number, h = 0, extra: Partial<import("./seed-types").Message> = {}) =>
    db.messages.push({ id: `m_${db.messages.length + 1}`, threadId, senderId, body, flagged: false, createdAt: daysAgo(ago, h), ...extra });

  thread("t_1", "j_1001", "u_sarah", "u_dave", 2);
  msg("t_1", "u_dave", "Hi Sarah, thanks for the details. Would Thursday morning suit for a quick survey?", 1, 6);
  msg("t_1", "u_sarah", "Thursday works. Is parking OK on the street?", 1, 4);
  msg("t_1", "u_dave", "Yes no problem. See you at 9am.", 1, 3);

  thread("t_2", "j_1003", "u_james", "u_kwame", 18);
  msg("t_2", "u_kwame", "Hi James, I've reviewed the drawings. Could we meet on site this week?", 17);
  msg("t_2", "u_james", "Sure – Wednesday 10am?", 17);
  msg("t_2", "u_kwame", "Perfect. To secure the slot I'd normally ask for a bank transfer upfront of 20%.", 12, 0, { flagged: true, flagReason: "off-platform payment language" });

  thread("t_3", "j_1006", "u_tom", "u_ben", 8);
  msg("t_3", "u_ben", "Morning Tom – happy to take cash only if that's easier.", 8, 2, { flagged: true, flagReason: "off-platform payment language" });
  msg("t_3", "u_tom", "Thanks Ben, please keep everything through the platform.", 7);

  thread("t_4", "j_1004", "u_james", "u_ellie", 38);
  msg("t_4", "u_ellie", "All finished – hope you love it!", 15);

  // ---- Reviews ----
  db.reviews.push(
    { id: "r_1", jobId: "j_1004", tradeId: "u_ellie", homeownerId: "u_james", quality: 5, reliability: 5, value: 4, tidiness: 5, createdAt: daysAgo(14),
      comment: "Ellie transformed our hallway. Meticulous prep, dust sheets everywhere, and finished a day early.", reply: "Thank you James – a pleasure working on such a lovely house!" },
    { id: "r_2", jobId: "j_1005", tradeId: "u_raj", homeownerId: "u_priya", quality: 5, reliability: 4, value: 5, tidiness: 4, createdAt: daysAgo(19),
      comment: "Boiler fitted within two days of accepting the quote. Explained the thermostat clearly. Great value." },
    { id: "r_3", jobId: "seed_hist_1", tradeId: "u_dave", homeownerId: "u_tom", quality: 5, reliability: 5, value: 5, tidiness: 5, createdAt: daysAgo(70),
      comment: "Rewired our whole house on time and on budget. Honest and tidy." },
    { id: "r_4", jobId: "seed_hist_2", tradeId: "u_dave", homeownerId: "u_priya", quality: 4, reliability: 5, value: 4, tidiness: 4, createdAt: daysAgo(110),
      comment: "EV charger installed neatly, good communication throughout." },
    { id: "r_5", jobId: "seed_hist_3", tradeId: "u_maria", homeownerId: "u_sarah", quality: 5, reliability: 4, value: 5, tidiness: 5, createdAt: daysAgo(90),
      comment: "Fixed a hidden leak other plumbers missed. Highly recommend." },
    { id: "r_6", jobId: "seed_hist_4", tradeId: "u_kwame", homeownerId: "u_james", quality: 5, reliability: 4, value: 4, tidiness: 4, createdAt: daysAgo(200),
      comment: "Loft conversion was superb. Kept us updated every day." },
    { id: "r_7", jobId: "seed_hist_5", tradeId: "u_ben", homeownerId: "u_tom", quality: 4, reliability: 4, value: 5, tidiness: 3, createdAt: daysAgo(150),
      comment: "Good repair on the chimney flashing; a few bits of debris left in the garden." },
  );

  db.disputes.push({ id: "d_1", jobId: "j_1003", raisedById: "u_james", status: "open", createdAt: daysAgo(10),
    reason: "Builder asked for a 20% bank transfer before starting, outside the platform. I'd like TrademanConnect to confirm this is normal before I pay." });

  db.notifications.push(
    { id: "n_1", userId: "u_sarah", text: "Dave Collins sent a quote for “Replace consumer unit”", href: "/account/jobs/j_1001", read: false, createdAt: daysAgo(2) },
    { id: "n_2", userId: "u_dave", text: "You unlocked “Replace consumer unit” for £2.50 — contact details are available", href: "/pro/leads/j_1001", read: false, createdAt: daysAgo(1) },
  );

  db.audit.push(
    { id: "a_1", actorId: "u_admin", action: "job.removed", target: "j_1007", detail: "Suspicious request – possible unauthorised entry", createdAt: daysAgo(5) },
    { id: "a_2", actorId: "u_admin", action: "verification.approved", target: "u_raj", detail: "Gas Safe Register", createdAt: daysAgo(30) },
  );

  return db;
}
