# Security and data protection

How TrademanConnect protects accounts and personal data, measured against the **OWASP Top 10 (2021)**, the OWASP ASVS and cheat sheets, and **UK GDPR / the Data Protection Act 2018**.

Report a vulnerability to support@trademanconnect.com. Please don't test against other people's accounts.

## Hardening review, 4 December 2026

| # | Finding | Severity | Fix |
|---|---------|----------|-----|
| 1 | 11 admin pages relied only on the admin layout's role check. Next.js doesn't re-run a layout on client navigation, so a crafted page-only request could render admin data (everyone's names, emails, phones, messages, audit log) for a non-admin. | Critical | Every admin page calls `requireUser("admin")` itself. Verified: a crafted request now gets only a redirect. |
| 2 | Session cookie was `userId.HMAC`: valid for 30 days with no server-side expiry or revocation, so logout, password change and suspension didn't end other sessions. A fallback signing secret was used if none was set. | High | Server-side sessions (`Session` table): random 256-bit token, only its SHA-256 stored, 30-day absolute and 7-day idle expiry, new token at each login. Revoked on logout, password change (other devices), suspension and deletion. `__Host-` cookie in production. No signing secret needed. |
| 3 | No throttling on login, sign-up, password checks or messages. | High | Postgres-backed rate limits (`lib/rate-limit.ts`): 8 logins per account and 40 per IP per 15 min, 5 sign-ups per IP per hour, plus limits on password checks, messages, quotes, job posts and data exports. |
| 4 | Login page published the demo accounts, including the admin password. | High (in production) | Shown only in development, or with `SHOW_DEMO_ACCOUNTS=true`. The seed refuses to run in production. |
| 5 | Open redirect: `/login?next=//evil.com` sent users off-site after login. | Medium | `safeRedirectPath` allows only paths on this site, for `next` and every form-supplied `back`. |
| 6 | No security headers. | Medium | Nonce-based CSP with `strict-dynamic` (`middleware.ts`), HSTS (production), `X-Frame-Options: DENY`, `frame-ancestors 'none'`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, COOP/CORP; `X-Powered-By` removed; `no-store` on personal pages and APIs. |
| 7 | scrypt at N=2^14, run synchronously (blocking the server for every login). | Medium | scrypt at OWASP's N=2^17, r=8, p=1, run asynchronously. Old hashes are upgraded automatically at the next login. |
| 8 | The sign-in email could be changed without the password (account takeover from a hijacked session). | Medium | Changing email needs the current password. |
| 9 | Login timing revealed whether an email was registered. | Low | Unknown emails are checked against a dummy hash, so both paths take the same time and get the same message. |
| 10 | Most text and number fields had no maximum; select values weren't checked against their lists. | Low–Medium | Every field is bounded (`LIMITS` in `lib/security.ts`), control and bidi-override characters are stripped, numbers are range-checked, select values must be known keys. Request bodies are capped at 256 KB. |
| 11 | Weak password rule (8+ characters). | Medium | 10–128 characters, a common-password blocklist, no single repeated character, and no email name in the password. |
| 12 | Six vulnerable dependencies reported by `npm audit` (PostCSS in Next.js; `effect` and `deepmerge-ts` in the Prisma CLI). All are build or CLI tools, not exposed to users. | Low | Pinned patched versions with npm `overrides`. `npm audit` reports 0 vulnerabilities. |
| 13 | No privacy notice, data download, account deletion or retention rules. | UK GDPR | See *Data protection* below. |
| 14 | Webhook errors echoed internal error text. | Low | Generic error response. |
| 15 | Admin accounts, which can see every user's personal data, were protected by a password alone. | High | Two-factor authentication required for admins. See *Two-factor authentication* below. |
| 16 | Email addresses were never confirmed: anyone could sign up with someone else's address, post jobs that sent trades (who pay £2.50) to an unreachable or unwilling person, and an email change took effect at once. | Medium | Email verification. See *Email verification* below. |
| 17 | No way to recover a forgotten password other than contacting support. | Medium | Password reset by email. See *Password reset* below. |

## Controls by OWASP Top 10 category

- **A01 Broken access control.** Every server action checks the role (`act()` → `requireUser`), and every mutation in `lib/domain.ts` checks ownership (job owner, thread participant, hired trade). Every protected page checks the role itself. Live-update topics check membership. Contact details appear only after a paid unlock.
- **A02 Cryptographic failures.** HTTPS with HSTS. scrypt password hashes, omitted from every query by default (`lib/prisma.ts`). Session tokens and rate-limit keys stored only as SHA-256.
- **A03 Injection / XSS.** Prisma parameterises all queries; the one raw query (the rate limiter) uses tagged-template parameters. React escapes all output, and nothing uses `dangerouslySetInnerHTML`. The nonce CSP blocks injected scripts.
- **A04 Insecure design.** Business rules live in one layer, run in transactions (SERIALIZABLE where caps apply), and are covered by 149 rule and security tests (`npm run test:rules`).
- **A05 Security misconfiguration.** Security headers; demo data disabled in production; minimal error output.
- **A06 Vulnerable components.** `npm audit` is clean. Run it in CI.
- **A07 Identification and authentication failures.** Two-factor authentication required for admins; email addresses confirmed by a single-use link; password reset by a 1-hour single-use link; server-side sessions with expiry and revocation; rate limiting; password policy; re-authentication for email change and account deletion; a "Signed-in devices" list with "sign out other devices".
- **A08 Software and data integrity failures.** Stripe webhooks are signature-verified, and return redirects are re-checked with Stripe before an unlock is trusted.
- **A09 Security logging and monitoring failures.** The audit log records sign-ins (and how the second factor was passed), failed sign-ins and failed two-factor codes on known accounts, two-factor setup, recovery-code use and resets, blocked sign-ins, logouts, sign-ups, password and email changes, session revocations, data exports, account deletion and every admin action.
- **A10 SSRF.** The server makes no requests to user-supplied URLs.
- **CSRF.** Server Actions check the request origin, and cookies are `SameSite=Lax`.

## Two-factor authentication (admins)

Follows the OWASP Multifactor Authentication Cheat Sheet. Code: `lib/totp.ts`, `lib/mfa.ts`, `app/login/2fa`.

- **Method.** Time-based one-time codes (RFC 6238: 6 digits, 30 seconds), which work with any authenticator app. It needs no SMS, which can be intercepted by SIM-swap.
- **Required for admins.** After the password, an admin gets only a *pending* session. It lasts 10 minutes and opens nothing except the two-factor page. An admin who hasn't set up two-factor must do so before going any further. Admins can't turn it off. As a backstop, a session for an admin without two-factor is never treated as signed in.
- **Session.** The session token is replaced after the password step and again after the second factor, so a token can never gain privileges it didn't have (no session fixation).
- **Secrets.** Encrypted at rest with AES-256-GCM using `MFA_ENCRYPTION_KEY`, and left out of every database query by default. Production refuses to run without the key.
- **Codes.** Each code is accepted once. The last used time step is stored and updated atomically, so a replayed or raced code fails. A drift of ±30 seconds is allowed. 5 attempts per 15 minutes, on top of the login limits.
- **Recovery.** 10 single-use recovery codes (about 50 bits each), stored as SHA-256 and shown once at setup. "Your security" (`/admin/security`) shows how many are left and makes new ones, which needs a current app code. If both the phone and the codes are lost, `npm run mfa:reset` (server access only) clears two-factor and ends all the person's sessions, and they must set it up again.

## Email verification

Code: `lib/email-verification.ts`, `lib/mail.ts`, `app/verify-email`.

- **What it unlocks.** Unconfirmed accounts can sign in and look around, but:
  - A homeowner's jobs aren't shown or announced to trades, and can't be unlocked. When the email is confirmed, waiting jobs go out to matching trades.
  - A trade can't unlock leads, isn't listed in search, and has no public profile.

  A banner on every page has a "Resend email" button (3 an hour).
- **Links.** Each link carries a 256-bit random token, and only its SHA-256 is stored. A link works once (consumed atomically, so two clicks racing can't both pass) and expires after 24 hours. A newer link replaces older ones. Expired links are purged daily.
- **Scanner-safe.** The link opens a page with a *Confirm* button, a POST. Mail security scanners that open links therefore don't use them up. The page sends no referrer and isn't cached.
- **No Host-header injection.** Links are always built from `NEXT_PUBLIC_SITE_URL`, never from the request, so a forged Host header can't put another domain (with the token) into an email.
- **Email change.** It needs the current password. The new address gets a link, and the account keeps its old address until that link is clicked. Then the old address is told about the change, and links to the old address stop working. A link only confirms the exact address it was sent to.
- **Failures are safe.** If email can't be sent (provider down, misconfigured), sign-up still succeeds, the error is logged, and the person can resend.
- **Audit log.** `auth.email_verified`, `account.email_change_requested` and `account.email_changed`, with addresses masked.

## Security alerts

### Password changes

Code: `lib/security-alerts.ts`. Whenever a password changes, from the profile or by a reset link, the account's email gets a "Your password was changed" message. It says:
- how the password was changed;
- when (UK time);
- the kind of device, as browser and OS only;
- how many other devices were signed out.

If it wasn't them, it tells them to:
1. Set a new password with "Forgot password?", which signs everyone out.
2. Secure their email account.
3. Contact support.

It never contains the password or a link that changes anything by itself. It's sent after the response, so a slow mail provider doesn't delay the page, and a failed send is logged, never shown as an error.

### Two-factor changes

The account's email is also told when:
- two-factor is turned on;
- new recovery codes are made (the old ones stop working);
- someone signs in with a recovery code instead of the app, with how many codes are left;
- support resets two-factor with `npm run mfa:reset`. The script reports if that email couldn't be sent, so support can tell the person another way.

Each alert explains what it would mean if it wasn't them, for example "someone knows your password and has linked their own authenticator app". It then gives the same steps to lock the account. Alerts never contain codes.

## Password reset

Follows the OWASP Forgot Password Cheat Sheet. Code: `lib/password-reset.ts`, `app/forgot-password`, `app/reset-password`. Linked from the login page.

- **No account enumeration.** The page gives the same answer for every address. The email is sent after the response (Next.js `after()`), so the timing doesn't reveal who is registered either. Suspended and deleted accounts get no link.
- **Links.** Each link carries a 256-bit random token, and only its SHA-256 is stored. A link lasts 1 hour, works once, and a newer request replaces older links. The token is used up in the same transaction as the password change, so two submissions racing can't both pass. A refused password (too short, too common) doesn't use up the link. Reset links don't work as email-confirmation links, and the other way round. A link stops working if the account's email has changed since it was sent.
- **Opening the link changes nothing.** It shows a form, and the password changes only when the form is sent. The page sends no referrer and isn't cached.
- **After a reset:**
  - Every session is ended. The reset doesn't sign the person in.
  - Two-factor is still asked for at the next sign-in, so access to an admin's mailbox alone can't take over the account.
  - The account's email is told the password was changed.
  - The failed-login counter is cleared.
  - Following the link also confirms the email address (it proves the mailbox), so a homeowner's waiting jobs go out to trades.
- **Rate limits.** 10 requests an hour per IP and 3 an hour per address, which stops someone flooding a victim's inbox. 10 new-password submissions per 15 minutes per IP.
- **Audit log.** `auth.password_reset_requested` and `auth.password_reset`.

## Job photos

Homeowners can add up to 6 photos to a job, when posting or later (`lib/job-photos.ts`, `lib/photo-redaction.ts`).

- **Upload checks (OWASP File Upload cheat sheet).** The type is decided from the file's content by sharp, not its name or the browser's claim; only JPEG, PNG and WebP are accepted (so SVG, which can carry scripts, is refused). Limits: 6 MB per file, 50 megapixels, 6 photos per job, and 20 photo uploads per hour per user on top of the job-posting limit. Rate limits run before any image work.
- **Re-encoding.** Every photo is decoded and written out as a new JPEG, at most 1600px. Nothing from the uploaded file is kept, so hidden data (EXIF GPS location, camera serial, embedded thumbnails) and anything appended to the file are gone. The browser also shrinks photos and strips their metadata before sending them, so location data normally never leaves the phone.
- **Contact blurring.** Tesseract OCR reads the text in each photo on our own server (the model ships with the app; nothing is fetched or sent anywhere). Phone numbers (allowing for OCR misreading 0 as O and similar), email and web addresses, full postcodes and UK number plates are pixelated and blurred in a second copy; small images are read at 2x as well. If a photo can't be checked it's refused, never stored unchecked. OCR misses some text (very small, angled, handwritten or stylised), which is why homeowners see what was blurred and can preview the trade view.
- **Who sees what** (`photoVariantFor` in `lib/queries.ts`, served by `/api/job-photos/[id]`). The homeowner and admins see the original. A trade sees the blurred copy while the job is a lead they could open (same rules as the lead page, including skill-first windows), and the original only after a paid unlock. Anyone else gets 404, and asking for `?v=original` changes nothing. Responses are `private, no-store`, `nosniff`, `image/jpeg`, with a sandboxing CSP.
- **Request size.** Server actions accept up to 12 MB because photos travel in the job form; `middleware.ts` returns 413 for any other POST over 256 KB (based on Content-Length), so the larger limit only applies to the two photo forms.
- **Data protection.** Photos are in the data export (as JPEG base64) and deleted with the account; homeowners can remove any photo at any time.

## Verification documents (photo ID, insurance)

Trades upload images of their documents on `/pro/profile` (`lib/verification-docs.ts`).

- **What's asked for.** Photo ID: the type (passport, UK photocard driving licence, national identity card, biometric residence permit or card) and 1–2 images; the document number is not stored, because the image is enough for the check (data minimisation). Insurance: 1–2 images of the certificate or schedule, or one PDF, with expiry date and optional policy number. Qualifications: image optional. Labels for ID and insurance are fixed, so a trade can't rename them.
- **Upload checks.** The same checks as job photos (`lib/images.ts`): type from the bytes (JPEG, PNG, WebP), 6 MB and 50 MP limits, re-encoded as a fresh JPEG with no metadata, kept at up to 2400px so they stay readable. No OCR or blurring: reviewers need the whole document. Uploads share the 20-per-hour photo limit.
- **Insurance PDFs (`lib/pdf-pages.ts`).** Accepted for insurance only, one file, up to 4 MB (it must fit in Vercel's 4.5 MB request limit). The PDF is never stored or served: Mozilla PDF.js renders its first 4 pages to images (2400px), which then go through the image checks above. Scripts, form actions, attachments, links and anything else not drawn on the page are left behind. PDF.js 6 has no code-evaluation path; system and web fonts and XFA forms are off, and it reads only the uploaded bytes plus its bundled fonts and CMaps. Parsing and rendering each time out after 20 seconds. Password-protected or broken PDFs are refused with a message. If pages were left out, the trade is told to upload the right page.
- **Encryption at rest.** Images are AES-256-GCM encrypted with `DOCUMENT_ENCRYPTION_KEY` (separate from the two-factor key, `lib/encryption.ts`) before they reach the database, so a database dump or backup doesn't expose ID documents. Without the key in production, uploads are refused with a message to the trade and the cause is logged.
- **Access.** `/api/verification-docs/[id]` serves an image only to the trade who uploaded it and to admins; everyone else gets 404. Every admin view is written to the audit log (`verification.document_viewed`). Responses are `private, no-store`, `nosniff`, `noindex`, with a sandboxing CSP. The review queue links to images rather than showing them, so only images actually opened are logged.
- **Retention.** Images are deleted by the daily jobs 30 days after an admin approves or rejects them (`DOCUMENT_RETENTION_DAYS`), and straight away when the account is deleted. The result, document type and expiry date stay. A resubmission replaces the earlier images, and an item can only be reviewed once per submission.
- **Rights.** Images still held are included, decrypted, in the trade's data export.

## Data protection (UK GDPR)

- **Transparency (Art. 13).** Privacy notice at `/privacy`, linked from the footer, sign-up and job posting. It contains 5 placeholders the business must complete (legal name, address, ICO number, hosting and database providers).
- **Access and portability (Art. 15, 20).** "Download my data" on the profile page (`/api/account/export`). The JSON file covers the account, jobs, quotes, payments, conversations, reviews, disputes, notifications, devices and account activity, and never includes the password hash.
- **Erasure (Art. 17).** "Delete my account" (password and typing DELETE). It removes name, email, phone and postcode, cancels open jobs and refunds the trades, removes job descriptions and the trade profile, drops moderation copies and notifications, and revokes all sessions. Payment records (6 years, HMRC), disputes and the audit trail are kept, anonymised. Deletion is blocked while a job is in progress or a dispute is open, so nobody is left without a contact.
- **Storage limitation (Art. 5(1)(e)).** `purgeExpiredData` (daily jobs) removes expired sessions and rate-limit rows, read notifications after 365 days, and moderation copies after 365 days.
- **Data minimisation.** Trades see only the area until they pay to unlock. Distances are worked out inside the app from a bundled table of postcode districts (Ordnance Survey Code-Point Open), so no postcode is sent to an outside lookup service, and matching uses only the district ("M14"), never the full postcode. Device labels store browser and OS, not the user agent. Rate-limit keys are hashed. No analytics or tracking.
- **Cookies (PECR).** One strictly necessary session cookie, so no consent banner is needed.
- **Security of processing (Art. 32).** The controls above.

## Recommended next steps (not yet done)

1. **Two-factor for everyone:** offer it to homeowners and trades as an opt-in (the sign-in flow already supports any role), and add passkeys (WebAuthn) as a phishing-resistant option.
2. **Alert on repeated failed two-factor codes**: the password was right but the code wasn't, a strong sign the password has leaked.
3. **Breached-password check** with the Have I Been Pwned k-anonymity API at sign-up and password change.
4. **Upload storage at scale:** job photos and verification documents are covered (see their sections above). Move the bytes from Postgres to private object storage (S3/R2) once volumes grow, keeping documents encrypted, and keep PDF.js up to date (it parses untrusted files; its output is only ever a re-encoded image).
5. **Operations:** encrypted backups with tested restores, centralised logs with alerts on failed-login spikes, a WAF/CDN, `npm audit` and dependency updates in CI, and an external penetration test before launch.
6. **Compliance paperwork:** ICO registration, a Data Protection Impact Assessment, data processing agreements with Stripe and the hosting and database providers, a record of processing activities, and a breach response plan (ICO notification within 72 hours).
