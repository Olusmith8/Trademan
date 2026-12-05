import Link from "next/link";
import type { JobStatus, QuoteStatus } from "@/lib/types";
import type { Badges } from "@/lib/queries";

export function Stars({ value, size = "sm" }: { value: number; size?: "sm" | "lg" }) {
  const full = Math.round(value);
  return (
    <span className={size === "lg" ? "text-xl" : "text-sm"} aria-label={`${value.toFixed(1)} out of 5`}>
      <span className="text-amber-400">{"★".repeat(full)}</span>
      <span className="text-slate-300">{"★".repeat(5 - full)}</span>
    </span>
  );
}

const tone = {
  gray: "bg-slate-100 text-slate-700",
  blue: "bg-brand-100 text-brand-800",
  green: "bg-emerald-100 text-emerald-800",
  amber: "bg-amber-100 text-amber-800",
  red: "bg-red-100 text-red-800",
  purple: "bg-violet-100 text-violet-800",
};
export function Badge({ children, color = "gray" }: { children: React.ReactNode; color?: keyof typeof tone }) {
  return <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${tone[color]}`}>{children}</span>;
}

const JOB: Record<JobStatus, [string, keyof typeof tone]> = {
  open: ["Open for trades", "blue"], shortlisting: ["Trades engaged", "purple"], hired: ["Hired", "amber"],
  completed: ["Completed", "green"], cancelled: ["Cancelled", "gray"], removed: ["Removed", "red"],
};
/** Pass awaiting (the job's tradeCompletedAt) to show a hired job the trade has marked finished. */
export const JobStatusBadge = ({ status, awaiting }: { status: JobStatus; awaiting?: Date | string | null }) =>
  status === "hired" && awaiting ? <Badge color="amber">Awaiting confirmation</Badge> : <Badge color={JOB[status][1]}>{JOB[status][0]}</Badge>;

const QUOTE: Record<QuoteStatus, [string, keyof typeof tone]> = {
  submitted: ["Quote sent", "blue"], hired: ["Hired", "green"], declined: ["Not selected", "gray"], withdrawn: ["Withdrawn", "gray"],
};
export const QuoteStatusBadge = ({ status }: { status: QuoteStatus }) => <Badge color={QUOTE[status][1]}>{QUOTE[status][0]}</Badge>;

export function VerifiedBadges({ b }: { b: Badges }) {
  return (
    <div className="flex flex-wrap gap-1">
      {b.verified && <Badge color="green">✔ Verified</Badge>}
      {b.id && !b.verified && <Badge color="blue">ID checked</Badge>}
      {b.insurance && <Badge color="blue">Insured</Badge>}
      {b.insuranceExpired && <Badge color="red">Insurance expired</Badge>}
      {b.qualifications.map((q) => <Badge key={q} color="purple">{q}</Badge>)}
    </div>
  );
}

export function Empty({ title, children, action }: { title: string; children?: React.ReactNode; action?: { href: string; label: string } }) {
  return (
    <div className="card p-10 text-center">
      <p className="font-semibold text-slate-800">{title}</p>
      {children && <div className="muted mt-1">{children}</div>}
      {action && <Link href={action.href} className="btn-primary mt-4">{action.label}</Link>}
    </div>
  );
}

export function Stat({ label, value, hint }: { label: string; value: React.ReactNode; hint?: string }) {
  return (
    <div className="card p-4">
      <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</div>
      <div className="mt-1 text-2xl font-bold text-slate-900">{value}</div>
      {hint && <div className="mt-0.5 text-xs text-slate-500">{hint}</div>}
    </div>
  );
}

export const gbp = (n: number) => "£" + n.toLocaleString("en-GB");
export const priceRange = (lo: number, hi: number) => (lo === hi ? gbp(lo) : `${gbp(lo)} – ${gbp(hi)}`);
type When = Date | string;
const ms = (d: When) => (typeof d === "string" ? Date.parse(d) : d.getTime());
export function ago(iso: When) {
  const s = (Date.now() - ms(iso)) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)}d ago`;
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}
export const date = (iso: When) => new Date(ms(iso)).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** Hidden field telling a server action where to send the user back to. */
export const Back = ({ to }: { to: string }) => <input type="hidden" name="back" value={to} />;
