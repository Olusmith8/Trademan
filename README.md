# TrademanConnect

**trademanconnect.com** — a marketplace connecting homeowners with vetted local tradespeople.
Benchmarked against Checkatrade and MyBuilder. See [docs/PRODUCT_ANALYSIS.md](docs/PRODUCT_ANALYSIS.md) for the competitive analysis, positioning and roadmap.

## Quick start

Requires Node 20+ and PostgreSQL 13+.

```bash
cp .env.example .env          # set DATABASE_URL (Stripe keys optional)
npm install                   # also runs prisma generate
npm run db:migrate            # create tables
npm run seed                  # load demo data (re-runnable)
npm run dev                   # http://localhost:3000
npm run test:rules            # integration test of the unlock rules (cleans up after itself)
```

Production deploys run `npm run db:deploy` (applies migrations without prompting).

| Role | Email | Password |
|---|---|---|
| Homeowner | sarah@example.com | password123 |
| Tradesperson | dave@collinselectrical.co.uk | password123 |
| Tradesperson | maria@flowplumbing.co.uk | password123 |
| Admin | admin@trademanconnect.com | admin123 |

New accounts must confirm their email address: until they click the emailed link, a homeowner's jobs aren't shown to trades and a trade can't unlock leads or appear in search. Locally the email is printed to the server log (look for `[mail]`). The demo accounts are already confirmed. "Forgot password?" on the login page emails a 1-hour reset link, which also appears in the server log locally.

Admins must use two-factor authentication. At the first admin sign-in you scan a QR code with an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password, Bitwarden) and save 10 recovery codes.

## The three portals

**Homeowner** (`/`, `/search`, `/post-job`, `/account`)
- Search trades by category, specialism and postcode, ranked on reviews, verification and response time (no paid placement)
- Post a job with an account created inline (no separate signup step), optionally saying what kind of job it is (e.g. Plumber → Leaks & burst pipes)
- **Job photos** (up to 6, when posting or later from the job page). Location data is stripped, and phone numbers, email and web addresses, postcodes and number plates found in the photos are blurred for trades until they unlock the job. The homeowner sees what was blurred and can preview the trade view
- Compare up to 2 structured quotes side by side (price range, duration, start date)
- The (up to 2) trades who unlock the job can see your contact details and you see theirs → chat → **Accept & hire** → complete (when the trade marks the job finished, the homeowner confirms it or disputes it; unanswered claims auto-confirm after 7 days) → 4-dimension review
- Cancel jobs, raise disputes
- **WhatsApp button** on each quote, waiting trade, hired trade and chat: opens a WhatsApp chat with the trade and a ready-written intro (trades can opt out on their profile)
- **My profile** (`/account/profile`): update name, email, phone and postcode, and change password. A mobile/phone number is required when posting a job and is saved to the profile

**Tradesperson** (`/pro`)
- Leads filtered by trade + service radius, showing how many of the 2 unlocks are left. Jobs that match your specialist skills are badged and listed first
- **Skill-first matching:** trades tick specialist skills per trade on their profile (`SKILLS` in `lib/catalog.ts`). When a job names a skill and at least 3 trades in range have it, only they are told and can see or unlock it for 24 hours; then the rest of the trade in range is told (`releaseSkillLeads`). With fewer than 3 skilled trades nearby the whole trade gets it straight away
- **Flat £2.50 per lead unlock** (no credits, no subscription), paid by card via Stripe Checkout. The unlock reveals the homeowner's contact details and lets you quote and message
- **Max 2 unlocks per job; once 2 trades have unlocked a job it is removed from the lead feed**
- Automatic refunds when the homeowner cancels, an admin removes the job, or the homeowner neither replies nor decides within 7 days
- Profile, service area, verification submissions with document images: photo ID (passport, UK photocard driving licence, national identity card or biometric residence permit), public liability insurance (photo or PDF of the certificate or schedule, with expiry date; PDFs are turned into page images and the PDF itself isn't kept) and qualifications (image optional). Images are encrypted, seen only by the trade and admins, and deleted 30 days after review
- Mark a hired job complete; the homeowner is asked to confirm or dispute
- Profile page also lets trades update their name, email and password
- **WhatsApp button** on unlocked leads, chats and jobs: opens a WhatsApp chat with the homeowner and a ready-written intro (only for UK mobiles whose owner ticked "This number is on WhatsApp")
- Payment history with refunds (`/pro/payments`), reply publicly to reviews, report problems

**Admin** (`/admin`)
- Marketplace KPIs: quote rate, hire rate, unlock revenue and refunds, queues
- Separate **Homeowners** and **Trades** lists (each with role-specific columns, filters and a detail page: jobs, disputes and reviews for homeowners; verification, unlock payments with refunds, quotes and reviews for trades)
- All jobs with filters, plus a full job timeline: quotes, **unlock payments (refund / retry a failed refund)**, every conversation (including the original text of redacted messages), disputes and audit events
- Remove or restore jobs (affected trades refunded automatically), suspend users
- Verification queue plus an expiring/expired insurance report
- Flagged-message moderation (off-platform payment language such as "cash only" or "bank transfer upfront")
- Dispute resolution with optional refund of the trades' unlocks, review moderation, audit log

## Architecture

- **Next.js 15 App Router**, React 19 Server Components, Server Actions, Tailwind CSS v4, TypeScript
- **PostgreSQL + Prisma 6.** Schema in `prisma/schema.prisma` (12 tables, enums, FK constraints, indexes incl. GIN indexes on trade categories and skills); migrations in `prisma/migrations/`.
- `lib/domain.ts` holds **all business rules** (the unlock cap, payments/refunds, lifecycle transitions, permissions). Every mutation runs in a transaction; the 2-unlock cap uses **SERIALIZABLE** isolation with automatic retry, so concurrent purchases can never exceed it (a pending checkout holds its slot for 30 minutes).
- `lib/payments.ts` wraps Stripe (Checkout, refunds, webhook verification). Refunds are claimed in the database first and sent to Stripe after commit, so a Stripe outage never blocks a cancellation; failures are recorded and can be retried from the admin job page.
- `lib/queries.ts` holds read models (search, leads, conversations) using Prisma includes to avoid N+1 queries.
- `lib/session.ts` keeps server-side sessions (random token in an HttpOnly cookie, only its SHA-256 stored), with expiry and revocation; every protected page checks the user's role itself. See [SECURITY.md](SECURITY.md).
- `lib/moderation.ts` handles contact-detail redaction and risk flagging.
- `lib/job-photos.ts` checks, re-encodes and blurs job photos (sharp + Tesseract OCR, run locally); `lib/photo-redaction.ts` decides what in the OCR'd text is a contact detail. `npx tsx --conditions react-server scripts/photo-ocr-check.ts <folder>` writes a sample original and blurred photo, to eyeball changes to the blur.
- `lib/postcodes.ts` works out distances from the postcode district (outward code, e.g. "M14") using district centres bundled in `lib/postcode-districts.ts` (2,863 districts, built from Ordnance Survey Code-Point Open). No outside service is called. Distances are straight-line and accurate to a mile or two; postcodes in the same district count as 1 mile apart. Great Britain only: Northern Ireland (BT) postcodes aren't in Code-Point Open and are refused.
  - To refresh the data (do it once a year; new districts appear occasionally): download Code-Point Open (CSV) from the OS Data Hub, unzip it, then run `node scripts/build-postcode-districts.mjs "<unzipped folder>/Data/CSV"`. Keep the OS/Royal Mail/National Statistics attribution in the footer and privacy notice (Open Government Licence v3.0).

## Production checklist
1. Point `DATABASE_URL` at managed Postgres (Neon, Supabase, RDS) and use a pooled connection string for serverless. Run `npm run db:deploy`.
2. Set `STRIPE_SECRET_KEY` and `NEXT_PUBLIC_SITE_URL`, and add a Stripe webhook to `https://trademanconnect.com/api/stripe/webhook` for `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed` and `checkout.session.expired`; put its signing secret in `STRIPE_WEBHOOK_SECRET`. Without a Stripe key the app runs in **demo mode** (unlocks succeed instantly, no card charged).
3. Serve over HTTPS only (HSTS is sent in production). If the app is not behind a proxy/CDN, set `TRUST_PROXY=false`.
4. Never run `npm run seed` against production (it refuses unless `ALLOW_DEMO_SEED=true`). Create the first admin by hand with a strong password; they set up two-factor at their first sign-in.
5. Set up email: create a Postmark server, verify the sending domain (SPF, DKIM, and a DMARC record), and set `POSTMARK_SERVER_TOKEN` and `EMAIL_FROM`. `NEXT_PUBLIC_SITE_URL` must be set, because email links never use the request's Host header. Mark the first admin's email as confirmed when you create it (`emailVerifiedAt`).
6. Set `MFA_ENCRYPTION_KEY` (`openssl rand -hex 32`) and keep it with your other secrets: it encrypts two-factor secrets, and admins can't sign in without it. If someone loses their phone and recovery codes, check who they are, then run `npm run mfa:reset -- <email> "<reason>"` on the server. Also set `DOCUMENT_ENCRYPTION_KEY` (a different `openssl rand -hex 32`): it encrypts verification document images, and uploads are refused without it. If it's lost, stored images can't be read and trades must upload again.
7. Fill in the placeholders in `app/privacy/page.tsx` (company name, address, ICO registration number, hosting and database providers) and register with the ICO.
8. Run the daily jobs from a cron (admins can also trigger them from the dashboard): `refundStaleUnlocks`, `autoConfirmCompletions` and `purgeExpiredData` (retention). Run `releaseSkillLeads` every 15–60 minutes so skill-first jobs reach the rest of the trade on time (it also runs whenever a trade opens their dashboard, and the lead feed opens jobs on time regardless).
9. Job photos live in Postgres (`JobPhoto`, two JPEGs of up to ~400 KB each per photo), which is fine for a launch. At scale, move the bytes to private object storage (S3/R2) and keep the access check in `/api/job-photos/[id]`. Photo checks use sharp and Tesseract OCR, and insurance PDFs are rendered with PDF.js and @napi-rs/canvas, all on the server: allow about 1 second and ~150 MB of memory per photo, and keep the OCR model files in the deployment (`next.config.ts` lists them for file tracing).
10. At scale, move verification images (encrypted) to private object storage alongside job photos; SMS notifications (Twilio).

Security and data protection are described in [SECURITY.md](SECURITY.md).
