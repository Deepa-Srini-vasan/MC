#!/usr/bin/env node
// Makes prisma/schema.postgres.prisma from prisma/schema.prisma.
// Prisma can't switch database type at runtime, so production (PostgreSQL) uses this copy.
// The models are copied unchanged; only the datasource provider differs.
// Run after every change to schema.prisma:  npm run db:pg:generate
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const src = path.join(root, "prisma", "schema.prisma");
const out = path.join(root, "prisma", "schema.postgres.prisma");

const text = fs.readFileSync(src, "utf8");
const re = /(datasource\s+db\s*\{[^}]*?provider\s*=\s*)"sqlite"/;
if (!re.test(text)) {
  console.error('Could not find `provider = "sqlite"` in the datasource block of prisma/schema.prisma');
  process.exit(1);
}
const header =
  "// GENERATED FILE: do not edit. Made from prisma/schema.prisma by scripts/database/make-postgres-schema.mjs.\n" +
  "// Edit schema.prisma, then run `npm run db:pg:generate`.\n\n";
fs.writeFileSync(out, header + text.replace(re, '$1"postgresql"'));
console.log("Wrote prisma/schema.postgres.prisma");
