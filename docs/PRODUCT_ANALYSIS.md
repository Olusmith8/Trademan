# TrademanConnect — Product Analysis & Strategy

**Domain:** trademanconnect.com
**Benchmarked against:** Checkatrade (checkatrade.com) and MyBuilder (mybuilder.com)

---

## 1. How the incumbents work

### Checkatrade — "vetted directory"
| Area | How it works |
|---|---|
| Homeowner entry | Search by trade + postcode → list of member trades ranked by rating/relevance. Optional "request a quote" sends the job to a few trades. |
| Trust model | Trades pay an annual membership; Checkatrade runs checks (ID, references, insurance for some trades) and publishes reviews. |
| Revenue | Subscription from trades (monthly/annual), regardless of how many jobs they win. |
| Strengths | Strong brand, large review base, "vetted" badge reassures homeowners. |
| Weaknesses | Trades pay a flat fee even in quiet months; results are dominated by those paying for prominence; homeowners must phone around; little structure for comparing quotes; nothing tracks the job once a trade is chosen. |

### MyBuilder — "job marketplace"
| Area | How it works |
|---|---|
| Homeowner entry | Post a job (category questions + description). Interested trades express interest; homeowner shortlists; contact details are swapped on shortlist. |
| Trust model | Feedback on completed jobs; some ID/insurance checks. |
| Revenue | Trades pay a fee when shortlisted (pay-per-lead). |
| Strengths | Homeowner effort is low; trades pay only for leads that show interest back. |
| Weaknesses | Trades still pay for shortlists that go nowhere (homeowner goes quiet, chooses someone else, or job was never real). Interest messages are free text, so prices can't be compared. Communication moves to phone/WhatsApp immediately, so the platform loses the record when a dispute happens. Little admin visibility once contact is swapped. |

### Shared gaps (the opportunity)
1. **No structured quotes.** Homeowners compare vague messages, not like-for-like prices.
2. **Lead cost risk sits entirely with trades.** Ghosted leads still cost money.
3. **Conversations leave the platform** → no audit trail, weak dispute handling, review fraud is harder to detect.
4. **Verification is a one-off badge.** Insurance expires; badges don't.
5. **Nothing after "hired".** No job status, milestones, or completion step tied to reviews.
6. **Single-score reviews.** One star rating hides *why* a trade is good or bad.

---

## 2. TrademanConnect positioning

> **"Post once. Compare real quotes. Hire with a full record."**

A hybrid of both models: a **vetted, searchable directory** (Checkatrade's strength) **plus** a **structured job marketplace** (MyBuilder's strength), with the job lifecycle and conversations kept on-platform so the admin team can actually protect both sides.

### Differentiators built into this MVP

| # | Feature | Fixes | Where in the app |
|---|---|---|---|
| 1 | **Structured quotes** — every expression of interest carries a price range, estimated duration and earliest start | Gap 1 | Trade: `/pro/leads/[id]` · Homeowner: side-by-side compare on `/account/jobs/[id]` |
| 2 | **Fair-lead model** — a flat £2.50 per lead unlock (no credits, no subscription); max 2 unlocks per job, after which the job leaves the lead feed; the unlock is auto-refunded if the homeowner cancels, the job is removed, or the homeowner doesn't reply or decide within 7 days | Gap 2 | `lib/domain.ts` (`startUnlock`, `cancelJob`, `refundStaleUnlocks`), `lib/payments.ts` |
| 3 | **On-platform messaging with risk flagging** — chat opens only once a trade has paid to unlock the job; off-platform payment language is flagged for admins | Gap 3 | `lib/moderation.ts`, Admin → Flagged messages |
| 4 | **Living verification** — ID, insurance (with expiry date) and trade qualifications (Gas Safe, NICEIC…) each reviewed by admin; expired insurance removes the badge automatically | Gap 4 | Trade: `/pro/profile` · Admin: `/admin/verifications` |
| 5 | **Job lifecycle** — Open → Trades engaged → Hired → Completed, with cancel/dispute paths | Gap 5 | Homeowner job page, Admin job timeline |
| 6 | **Multi-dimension reviews** — quality, reliability, value, tidiness; only from hired + completed jobs; trade can reply publicly | Gap 6 | Homeowner job page, trade profile |
| 7 | **Admin command centre** — every job, quote, conversation, dispute and audit event in one place, with moderation actions | Gap 3 | `/admin/*` |

### Roadmap (not in MVP)
- Milestone payments / escrow via Stripe Connect (unlock payments already use Stripe Checkout).
- Photo uploads to object storage (S3/R2) for jobs and portfolios.
- SMS/email notifications (Postmark/Twilio) on new quote, unlock, message.
- Real postcode geocoding (postcodes.io) instead of the built-in area table.

---

## 3. Personas & core journeys

**Homeowner (Sarah, 38, renovating a kitchen)**
1. Searches "Plumber, M1" *or* posts a job via a 3-step wizard.
2. Receives up to 2 structured quotes; compares price/duration/start/rating side by side.
3. Sees each unlocking trade's contact details, chats, and clicks **Accept & hire** on one.
4. Marks job complete → leaves a 4-dimension review.

**Tradesperson (Dave, sole-trader electrician)**
1. Registers, picks trades + service radius, uploads ID/insurance/qualifications.
2. Browses leads that match trade + radius for free, and sees how many of the 2 unlocks are left.
3. Pays a flat £2.50 to unlock a lead (homeowner contact + quoting), then sends a structured quote.
4. Chats, gets hired, completes, replies to review.

**Admin (Trust & Safety / Ops)**
1. Dashboard of marketplace health: jobs, quote rate, hire rate, open disputes, verification queue.
2. Reviews verification documents, approves/rejects.
3. Monitors any job's full timeline including conversations; removes fraudulent jobs.
4. Reviews flagged messages; suspends users; resolves disputes with unlock refunds; refunds or retries any unlock payment.

---

## 4. Success metrics
| Metric | Target |
|---|---|
| Jobs receiving ≥1 quote within 24h | > 85% |
| Job → hire conversion | > 40% (MyBuilder benchmark is believed to be lower) |
| Trade lead ROI (hires ÷ £ spent on unlocks) | Track per trade; refund policy should keep wasted spend < 15% |
| Messages kept on-platform until hire | > 90% |
| Verified-insurance coverage of active trades | 100% (expired = hidden badge) |
