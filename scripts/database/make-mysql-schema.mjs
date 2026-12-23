#!/usr/bin/env node
// Makes prisma/mysql/schema.prisma from prisma/schema.prisma.  Run after every change to it:  npm run db:mysql:generate
// Besides the provider, text columns change: Prisma's MySQL default is VARCHAR(191), too short for descriptions, addresses
// or JSON. Text that isn't part of a key becomes TEXT / MEDIUMTEXT; keys stay short enough for MySQL's index size limit.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const out = path.join(root, "prisma", "mysql", "schema.prisma");
let text = fs.readFileSync(path.join(root, "prisma", "schema.prisma"), "utf8").replace(/\r\n/g, "\n");

const provider = /(datasource\s+db\s*\{[^}]*?provider\s*=\s*)"sqlite"/;
if (!provider.test(text)) {
  console.error('Could not find `provider = "sqlite"` in the datasource block of prisma/schema.prisma');
  process.exit(1);
}
text = text.replace(provider, '$1"mysql"');

// Can hold more than TEXT's 64 KB (about 21,000 Tamil or Hindi letters).
const LONG = new Set(["body", "config", "summary", "lines", "matches", "steps", "ingredients", "description", "value", "payload", "message", "detail"]);
// Keys whose values can be longer than 191 characters.
const KEY_LENGTH = { "BankStatementLine.description": 500, "Redirect.fromPath": 500, "PushSubscription.endpoint": 700, "ProductAttributeValue.value": 500, "RateHit.key": 300 };

text = text.replace(/^model (\w+) \{\n([\s\S]*?)^\}/gm, (_, model, body) => {
  const keys = new Set();
  const add = (list) => list.split(",").forEach((f) => keys.add(f.trim().replace(/\(.*/, "")));
  for (const m of body.matchAll(/@@(?:index|unique|id)\(\[([^\]]+)\]/g)) add(m[1]);
  for (const m of body.matchAll(/fields:\s*\[([^\]]+)\]/g)) add(m[1]); // foreign keys are indexed too
  const lines = body.split("\n").map((line) => {
    const m = line.match(/^(\s+(\w+)\s+String\??)([^\S\n]*)([^/]*?)(\s*\/\/.*)?$/);
    if (!m || m[4].includes("@db.")) return line;
    const [, head, name, , attrs, comment = ""] = m;
    const key = /@id\b|@unique\b/.test(attrs) || keys.has(name);
    const def = attrs.match(/@default\("([^"]*)"\)/)?.[1];
    if (key) return KEY_LENGTH[`${model}.${name}`] ? `${head} ${attrs} @db.VarChar(${KEY_LENGTH[`${model}.${name}`]})${comment}` : line;
    if (/@default\(cuid|@default\(uuid/.test(attrs)) return line;
    const type = LONG.has(name) ? "@db.MediumText" : "@db.Text";
    if (def === undefined) return `${head} ${attrs} ${type}${comment}`;
    // Short codes such as "PENDING" stay VARCHAR. Lists and JSON ("", "[]", "{}") can grow; TEXT needs its default as an expression.
    if (def === "" || /^[[{]/.test(def)) return `${head} ${attrs.replace(/@default\("[^"]*"\)/, `@default(dbgenerated("('${def}')"))`)} ${type}${comment}`;
    return line;
  });
  return `model ${model} {\n${lines.join("\n")}}`;
});

const header =
  "// GENERATED FILE: do not edit. Made from prisma/schema.prisma by scripts/database/make-mysql-schema.mjs.\n" +
  "// Edit prisma/schema.prisma, then run `npm run db:mysql:generate`.\n\n";
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, header + text);
console.log("Wrote prisma/mysql/schema.prisma");
