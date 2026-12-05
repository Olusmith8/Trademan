export type Role = "homeowner" | "trade" | "admin";
export type UserStatus = "active" | "suspended";

export interface User {
  id: string;
  role: Role;
  name: string;
  email: string;
  passwordHash: string;
  phone?: string;
  postcode: string;
  status: UserStatus;
  createdAt: string;
}

export type CheckStatus = "missing" | "pending" | "approved" | "rejected";

export interface VerificationItem {
  id: string;
  kind: "id" | "insurance" | "qualification";
  label: string; // e.g. "Public liability insurance", "Gas Safe"
  reference?: string; // policy / registration number
  expiresAt?: string; // ISO date
  status: CheckStatus;
  note?: string; // admin note on rejection
  submittedAt?: string;
}

export interface TradeProfile {
  userId: string;
  businessName: string;
  trades: string[]; // category slugs
  skills?: string[]; // "<trade>:<skill>" keys from lib/catalog.ts SKILLS
  bio: string;
  postcode: string;
  radiusMiles: number;
  yearsExperience: number;
  dayRate?: number;
  responseHours: number;
  verifications: VerificationItem[];
}

export type JobStatus =
  | "open"
  | "shortlisting"
  | "hired"
  | "completed"
  | "cancelled"
  | "removed";

export interface Job {
  id: string;
  homeownerId: string;
  title: string;
  category: string;
  skill?: string | null;
  description: string;
  postcode: string;
  budget: string; // band key
  timing: string; // timing key
  propertyType: string;
  status: JobStatus;
  hiredTradeId?: string;
  removedReason?: string;
  createdAt: string;
  updatedAt: string;
  completedAt?: string;
}

export type QuoteStatus = "submitted" | "hired" | "declined" | "withdrawn";

export interface Quote {
  id: string;
  jobId: string;
  tradeId: string;
  message: string;
  priceLow: number;
  priceHigh: number;
  durationDays: number;
  earliestStart: string; // ISO date
  status: QuoteStatus;
  createdAt: string;
}

export interface Thread {
  id: string;
  jobId: string;
  homeownerId: string;
  tradeId: string;
  createdAt: string;
}

export interface Message {
  id: string;
  threadId: string;
  senderId: string;
  body: string;
  originalBody?: string; // kept for admin when redacted
  flagged: boolean;
  flagReason?: string;
  reviewed?: boolean;
  createdAt: string;
}

export interface Review {
  id: string;
  jobId: string;
  tradeId: string;
  homeownerId: string;
  quality: number;
  reliability: number;
  value: number;
  tidiness: number;
  comment: string;
  reply?: string;
  hidden?: boolean;
  createdAt: string;
}

export type DisputeStatus = "open" | "resolved";

export interface Dispute {
  id: string;
  jobId: string;
  raisedById: string;
  reason: string;
  status: DisputeStatus;
  resolution?: string;
  createdAt: string;
  resolvedAt?: string;
}

export interface Notification {
  id: string;
  userId: string;
  text: string;
  href: string;
  read: boolean;
  createdAt: string;
}

export interface AuditEvent {
  id: string;
  actorId: string;
  action: string;
  target: string;
  detail?: string;
  createdAt: string;
}

export interface Unlock { id: string; jobId: string; tradeId: string; amountPence: number; status: "paid" | "refunded"; provider: string; paymentRef: string; createdAt: string; paidAt: string; refundedAt?: string; refundReason?: string; refundRef?: string }

export interface Database {
  unlocks: Unlock[];
  users: User[];
  trades: TradeProfile[];
  jobs: Job[];
  quotes: Quote[];
  threads: Thread[];
  messages: Message[];
  reviews: Review[];
  disputes: Dispute[];
  notifications: Notification[];
  audit: AuditEvent[];
}
