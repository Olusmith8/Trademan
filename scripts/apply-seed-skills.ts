/** One-off for an existing demo database: copy the seed's skills onto seeded trades and jobs without reseeding. */
import { PrismaClient } from "@prisma/client";
import { seedDatabase } from "../prisma/seed-data";

async function main() {
  const prisma = new PrismaClient();
  const db = seedDatabase({ demo: "", admin: "" }); // hashes unused: only skills are copied
  let t = 0, j = 0;
  for (const p of db.trades) if (p.skills?.length) t += (await prisma.tradeProfile.updateMany({ where: { userId: p.userId }, data: { skills: p.skills } })).count;
  for (const job of db.jobs) if (job.skill) j += (await prisma.job.updateMany({ where: { id: job.id, skill: null }, data: { skill: job.skill } })).count;
  console.log(`${t} trades and ${j} jobs updated`);
  await prisma.$disconnect();
}
main();
