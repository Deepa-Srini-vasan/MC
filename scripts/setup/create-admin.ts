/**
 * Creates (or resets) a store admin without loading the sample catalogue from prisma/seed.ts.
 * Use it on a fresh production database:
 *   ADMIN_PASSWORD='a long temporary password' npx tsx scripts/setup/create-admin.ts 98XXXXXXXX "Owner Name"
 * The admin must change the password at first sign-in and should then turn on two-step login.
 */
import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";
import { firstAdminProblem } from "../../src/lib/auth/passwordRules";

async function main() {
  const [phoneArg, ...nameParts] = process.argv.slice(2);
  const phone = (phoneArg ?? "").replace(/\D/g, "").replace(/^91(?=\d{10}$)/, "");
  const password = process.env.ADMIN_PASSWORD ?? "";
  if (!/^[6-9]\d{9}$/.test(phone)) throw new Error('usage: ADMIN_PASSWORD=... npx tsx scripts/setup/create-admin.ts <10-digit mobile> "Name"');
  if (!password) throw new Error("Set ADMIN_PASSWORD in the environment, not on the command line arguments");
  const problem = firstAdminProblem(phone, password);
  if (problem) throw new Error(problem);
  const name = nameParts.join(" ").trim() || "Store Admin";
  const db = new PrismaClient();
  const hash = await bcrypt.hash(password, 10);
  const data = { role: "ADMIN", password: hash, staffActive: true, mustChangePassword: true, passwordChangedAt: new Date(), failedLogins: 0, lockedUntil: null };
  await db.user.upsert({ where: { phone }, update: { ...data, name }, create: { phone, name, ...data } });
  await db.$disconnect();
  console.log(`Admin ${phone} is ready. Sign in at /admin/login and change the password.`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
