// Domain types come straight from the Prisma schema (prisma/schema.prisma).
import type { User as UserRow } from "@prisma/client";
export type {
  Role, UserStatus, CheckStatus, VerificationKind, JobStatus, QuoteStatus, DisputeStatus,
  TradeProfile, Verification, Job, Quote, Thread, Message, Unlock, UnlockStatus, Review, Dispute, Notification, AuditEvent, Session,
} from "@prisma/client";
/** A user as the app sees it: the password hash is omitted from queries by default (see lib/prisma.ts). */
export type User = Omit<UserRow, "passwordHash" | "totpSecret">;
