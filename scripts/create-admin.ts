/**
 * Create the first admin on a live database (the seed refuses to run in production).
 *
 *   npm run admin:create -- you@yourcompany.com "Your Name"
 *
 * Asks for the password without showing it (at least 12 characters). Point DATABASE_URL / DIRECT_URL at the database
 * first (for example in a .env.production file, kept out of git:
 * npx tsx --conditions=react-server --env-file=.env.production scripts/create-admin.ts <email> "<name>"). The admin sets up two-factor
 * at their first sign-in.
 */
import { createInterface } from "node:readline";
import { prisma } from "../lib/prisma";
import { hashPassword } from "../lib/auth-crypto";

function askHidden(question: string): Promise<string> {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    const out = rl as unknown as { _writeToOutput: (s: string) => void; output: NodeJS.WriteStream };
    let shown = false;
    out._writeToOutput = (s: string) => { if (!shown) { out.output.write(s); shown = true; } };
    rl.question(question, (answer) => { rl.close(); process.stdout.write("\n"); resolve(answer); });
  });
}

async function main() {
  const [rawEmail, ...nameParts] = process.argv.slice(2);
  const email = (rawEmail ?? "").trim().toLowerCase();
  const name = nameParts.join(" ").trim();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || !name) {
    console.error('Usage: npm run admin:create -- <email> "<full name>"');
    process.exit(2);
  }
  if (await prisma.user.findUnique({ where: { email } })) { console.error(`An account with ${email} already exists.`); process.exit(1); }
  const password = await askHidden("Password (at least 12 characters): ");
  if (password.length < 12) { console.error("Too short: use at least 12 characters."); process.exit(1); }
  if ((await askHidden("Same password again: ")) !== password) { console.error("The passwords don't match."); process.exit(1); }
  await prisma.user.create({
    data: { role: "admin", name, email, postcode: "", passwordHash: await hashPassword(password), emailVerifiedAt: new Date() },
  });
  console.log(`Admin ${email} created. Sign in at /login; you'll be asked to set up two-factor first.`);
  await prisma.$disconnect();
}
main().catch((e) => { console.error(e); process.exit(1); });
