/**
 * One-off: turns every uploaded JPG / PNG photo into WebP and updates the database to match.
 * New uploads are already saved as WebP (src/lib/content/uploads.ts); this converts the older ones.
 *
 *   npx tsx scripts/database/convert-uploads-to-webp.ts            # show what would change
 *   npx tsx scripts/database/convert-uploads-to-webp.ts --apply    # convert and update
 *
 * Works with local uploads and with STORAGE=s3, on SQLite and PostgreSQL. Uploads are found
 * through the database (every text field is searched for random upload names like
 * "3f9c…e1.png"), so a file nothing points at is left alone. Each file is converted, saved as
 * "<same name>.webp", every field that mentions it is updated, and only then is the old file removed.
 * Take a database backup first (npm run backup:db).
 */
import { Prisma } from "@prisma/client";
import { db } from "../../src/lib/core/db";
import { storage } from "../../src/lib/core/storage";
import { toWebp } from "../../src/lib/content/uploads";

const apply = process.argv.includes("--apply");
const NAME = /\b([a-f0-9]{32})\.(png|jpg)\b/g;

type Hit = { model: string; field: string; id: unknown; idField: string };

const lower = (s: string) => s[0].toLowerCase() + s.slice(1);

async function main() {
  const models = Prisma.dmmf.datamodel.models;
  const found = new Map<string, Hit[]>(); // "hash.png" -> where it is used

  for (const m of models) {
    const idField = m.fields.find((f) => f.isId)?.name;
    const textFields = m.fields.filter((f) => f.kind === "scalar" && (f.type === "String" || f.type === "Json")).map((f) => f.name);
    if (!idField || textFields.length === 0) continue;
    const delegate = (db as unknown as Record<string, { findMany: (a: object) => Promise<Record<string, unknown>[]> }>)[lower(m.name)];
    const select = Object.fromEntries([idField, ...textFields].map((f) => [f, true]));
    const rows = await delegate.findMany({ select });
    for (const row of rows) {
      for (const field of textFields) {
        const v = row[field];
        const text = typeof v === "string" ? v : v == null ? "" : JSON.stringify(v);
        for (const match of text.matchAll(NAME)) {
          const hits = found.get(match[0]) ?? [];
          hits.push({ model: m.name, field, id: row[idField], idField });
          found.set(match[0], hits);
        }
      }
    }
  }

  if (found.size === 0) return console.log("No JPG or PNG uploads are used. Nothing to do.");
  console.log(`${found.size} upload(s) to convert${apply ? "" : " (dry run: add --apply to convert)"}:`);

  const store = storage();
  for (const [oldName, hits] of found) {
    const newName = oldName.replace(/\.(png|jpg)$/, ".webp");
    const where = [...new Set(hits.map((h) => `${h.model}.${h.field}`))].join(", ");
    if (!apply) { console.log(`  ${oldName} -> ${newName}  (${where})`); continue; }

    const buf = await store.get(oldName);
    if (!buf) { console.log(`  ${oldName}: file missing, skipped`); continue; }
    const webp = await toWebp(buf);
    if (!(await store.get(newName))) await store.put(newName, webp, "image/webp");

    for (const h of hits) {
      const model = models.find((m) => m.name === h.model)!;
      const delegate = (db as unknown as Record<string, { findUnique: (a: object) => Promise<Record<string, unknown> | null>; update: (a: object) => Promise<unknown> }>)[lower(h.model)];
      const row = await delegate.findUnique({ where: { [h.idField]: h.id } });
      if (!row) continue;
      const isJson = model.fields.find((f) => f.name === h.field)?.type === "Json";
      const before = row[h.field];
      const text = isJson ? JSON.stringify(before) : String(before);
      const after = text.split(oldName).join(newName);
      const data: Record<string, unknown> = { [h.field]: isJson ? JSON.parse(after) : after };
      // Photo records also keep the file type and size.
      if (row[h.field] === oldName && "mimeType" in row) data.mimeType = "image/webp";
      if (row[h.field] === oldName && "sizeBytes" in row) data.sizeBytes = webp.length;
      await delegate.update({ where: { [h.idField]: h.id }, data });
    }
    await store.remove(oldName);
    console.log(`  ${oldName} -> ${newName}  ${Math.round(buf.length / 1024)} KB -> ${Math.round(webp.length / 1024)} KB  (${where})`);
  }
}

main()
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(() => db.$disconnect());
