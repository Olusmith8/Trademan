import Link from "next/link";
import { RETENTION } from "@/lib/domain";
import { STALE_UNLOCK_DAYS } from "@/lib/catalog";

export const metadata = { title: "Privacy notice" };

const UPDATED = "6 December 2026";

/**
 * UK GDPR Art. 13 privacy notice for Raize Technologies Ltd. Company facts come from Companies House (17225613) and the
 * ICO register (ZC151322); update them here if they change.
 */
export default function Privacy() {
  const H = ({ children }: { children: React.ReactNode }) => <h2 className="mt-8 text-lg font-bold text-brand-800">{children}</h2>;
  return (
    <article className="mx-auto max-w-3xl px-4 py-10 text-slate-700 [&_li]:mt-1 [&_p]:mt-3 [&_ul]:mt-2 [&_ul]:list-disc [&_ul]:pl-5">
      <h1 className="h1">Privacy notice</h1>
      <p className="muted">Last updated {UPDATED}</p>

      <H>Who we are</H>
      <p>TrademanConnect (trademanconnect.com) is operated by <strong>Raize Technologies Ltd</strong>, a company registered in England and Wales (company number 17225613), whose registered office is Ground Floor, Radley House, Richardshaw Road, Leeds, LS28 6LE. We are registered with the Information Commissioner&apos;s Office under number <strong>ZC151322</strong>. We are the data controller for the personal data described here. Contact us about privacy at <a className="link" href="mailto:support@trademanconnect.com">support@trademanconnect.com</a>.</p>

      <H>What we collect</H>
      <ul>
        <li><strong>Account details:</strong> name, email, phone number, postcode, password (stored only as a one-way hash), and whether your number is on WhatsApp.</li>
        <li><strong>Jobs and quotes:</strong> job titles, descriptions, area postcode, budget and timing; quotes, prices and start dates.</li>
        <li><strong>Job photos</strong> you choose to add. We remove hidden data from them (including GPS location and camera details) as they arrive, and keep a second copy in which phone numbers, email and web addresses, postcodes and number plates we spot are blurred. The text in your photos is read automatically on our own servers to find these; photos aren&apos;t sent to anyone else for this. Trades see the blurred copy until they unlock your job, then the original.</li>
        <li><strong>Messages</strong> between homeowners and trades on the platform, and reviews.</li>
        <li><strong>Tradespeople:</strong> business name, trades, service area, and what you submit for verification: the type of photo ID and an image of it, an image or PDF of your insurance certificate or schedule with its policy number and expiry date (we turn a PDF into pictures of its first pages and don&apos;t keep the file itself), and qualification details. We use these only to check who you are and that you&apos;re insured; they&apos;re encrypted, and only our verification team can see them (each time they open one is logged). Homeowners only ever see the &ldquo;Verified&rdquo; and &ldquo;Insured&rdquo; badges.</li>
        <li><strong>Payments:</strong> records of £2.50 lead unlocks and refunds. Card details are entered on Stripe&apos;s pages and never reach us.</li>
        <li><strong>Usage and performance statistics:</strong> which pages are visited, where visitors came from, and how quickly pages load, along with the browser, device type and country. We collect these with Vercel Web Analytics and Vercel Speed Insights. They use no cookies and don&apos;t identify you; we only see totals.</li>
        <li><strong>Security data:</strong> the devices you&apos;re signed in on (browser and operating system only), sign-in and account-change events, and short-lived counters used to block password guessing.</li>
      </ul>

      <H>Why we use it, and our lawful basis</H>
      <ul>
        <li><strong>To run the service you signed up for</strong> (contract): matching jobs with trades, sharing your contact details with the trades who unlock your job, quotes, messages, reviews and payments.</li>
        <li><strong>To keep the platform safe</strong> (legitimate interests): verifying trades, moderating messages for off-platform payment scams, preventing fraud and account takeover, and resolving disputes.</li>
        <li><strong>To understand how the site is used and keep it fast</strong> (legitimate interests): anonymous visit and page-speed statistics.</li>
        <li><strong>To meet legal obligations</strong>: keeping payment records for tax and accounting.</li>
      </ul>
      <p>We don&apos;t sell your data, use it for advertising, or make decisions about you by automated means alone.</p>

      <H>Who we share it with</H>
      <ul>
        <li><strong>Tradespeople who unlock your job</strong> (at most two per job) see your name, phone, email and job postcode. Before that, trades see only the area and job details.</li>
        <li><strong>Homeowners</strong> see a trade&apos;s public profile, and their contact details once the trade has unlocked their job.</li>
        <li><strong>Service providers</strong> acting on our instructions: Stripe (payments), Postmark (sending account emails, such as confirmation links), Vercel (website hosting, and our visit and page-speed statistics) and Supabase (database). Where any of them process data outside the UK, we rely on UK adequacy regulations or the ICO&apos;s International Data Transfer Agreement.</li>
        <li>Police or regulators where the law requires it.</li>
      </ul>

      <H>How long we keep it</H>
      <ul>
        <li>Account data: while your account is open. When you delete it, we remove your name, email, phone and postcode straight away.</li>
        <li>Job photos: until you remove them or delete your account (then straight away).</li>
        <li>Images of ID and insurance documents: deleted 30 days after we approve or reject them (or straight away if you delete your account). We keep the result, the document type and its expiry date.</li>
        <li>Payment and refund records: 6 years after the payment (HMRC requirement), anonymised if you delete your account.</li>
        <li>Messages and reviews: while the account that wrote them is open; after deletion they remain visible to the other party under &ldquo;Deleted user&rdquo;.</li>
        <li>Read notifications: {RETENTION.notificationsDays} days. Copies of moderated messages: {RETENTION.moderationCopyDays} days.</li>
        <li>Sign-in sessions: up to 30 days, ending sooner after 7 days of inactivity or when you sign out.</li>
        <li>Disputes and our audit log: 6 years, in case of legal claims.</li>
        <li>Unlock fees are refunded automatically if a homeowner doesn&apos;t respond within {STALE_UNLOCK_DAYS} days.</li>
      </ul>

      <H>Cookies</H>
      <p>We use a single cookie, which keeps you signed in. It is strictly necessary for the service, so it doesn&apos;t need consent. We use no analytics, advertising or tracking cookies. Our visit and page-speed statistics (Vercel Web Analytics and Speed Insights) work without cookies and without storing anything on your device.</p>

      <H>Your rights</H>
      <p>You can ask to access, correct, delete or move your data, object to or restrict how we use it. You can do much of this yourself on your profile page: <strong>Download my data</strong> and <strong>Delete my account</strong>. For anything else, email us; we&apos;ll respond within one month.</p>
      <p>If you&apos;re unhappy with how we handle your data, you can complain to the Information Commissioner&apos;s Office at <a className="link" href="https://ico.org.uk/make-a-complaint/" rel="noopener noreferrer" target="_blank">ico.org.uk</a> or on 0303 123 1113.</p>

      <H>How we match jobs and trades</H>
      <p>We match a job to tradespeople by trade, by the kind of work (if you choose one), and by distance. Distance is worked out from the first half of the postcode (for example &quot;M14&quot;) using a table held on our own servers. Your postcode isn&apos;t sent to anyone else to do this, and trades see only that first half until they unlock your job. Trades who list the kind of work you chose hear about your job first, for up to a day, then the rest of the trade nearby.</p>
      <p className="text-sm text-slate-600">Postcode locations: contains OS data © Crown copyright and database right 2026; Royal Mail data © Royal Mail copyright and database right 2026; National Statistics data © Crown copyright and database right 2026. Licensed under the <a className="link" href="https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/" rel="noopener noreferrer" target="_blank">Open Government Licence v3.0</a>.</p>

      <H>Security</H>
      <p>Connections are encrypted (HTTPS). Passwords are hashed with scrypt, sign-in is rate limited, and contact details are only shown to the people who need them. If a breach puts your rights at risk we&apos;ll tell you and the ICO without undue delay.</p>

      <p className="mt-10"><Link href="/" className="link">← Back to TrademanConnect</Link></p>
    </article>
  );
}
