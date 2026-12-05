import "server-only";
import { Prisma, PrismaClient } from "@prisma/client";

/**
 * Password hashes and two-factor secrets are omitted from every query by default (defence in depth: a hash can never leak into a page,
 * export or log by accident). Code that verifies a password asks for it explicitly with omit: { passwordHash: false }.
 */
const make = () => new PrismaClient({ log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"], omit: { user: { passwordHash: true, totpSecret: true } } });
const g = globalThis as unknown as { prisma?: ReturnType<typeof make> };
export const prisma = g.prisma ?? make();
if (process.env.NODE_ENV !== "production") g.prisma = prisma;

export type Tx = Omit<typeof prisma, "$connect" | "$disconnect" | "$on" | "$transaction" | "$extends">;

/**
 * Run fn in a transaction. Rules that enforce caps (unlocks per job) use
 * SERIALIZABLE isolation so concurrent requests can't both pass the check; serialization
 * conflicts (P2034) are retried.
 */
export async function inTx<T>(fn: (tx: Tx) => Promise<T>, serializable = false): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await prisma.$transaction(fn, serializable ? { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 10_000 } : { timeout: 10_000 });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2034" && attempt < 3) continue;
      throw e;
    }
  }
}
