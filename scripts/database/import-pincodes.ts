/**
 * Loads India Post's pincode directory so address forms can pre-fill city, state and area.
 *
 *   1. Download "All India Pincode Directory" as CSV from data.gov.in (free, Government Open Data
 *      License – India): https://www.data.gov.in/catalog/all-india-pincode-directory
 *   2. npm run pincodes:import -- path/to/file.csv
 *
 * Replaces the whole directory each time (run it again when a new edition is published). Rows with
 * a bad pincode or an unknown state are skipped and counted. Needs about a minute for ~165,000 rows.
 */
import { readFileSync } from "node:fs";
import { PrismaClient } from "@prisma/client";
import { parseCsv } from "../../src/lib/core/csvImport";
import { directoryColumns, toPincodeRow, type PincodeRow } from "../../src/lib/shipping/pincodeDirectoryParse";

const file = process.argv[2];
if (!file) {
  console.error("Usage: npm run pincodes:import -- path/to/all_india_pincode_directory.csv");
  process.exit(1);
}

const db = new PrismaClient();

async function main() {
  const parsed = parseCsv(readFileSync(file, "utf8"), { maxRows: 400_000 });
  const found = directoryColumns(parsed.header);
  if ("missing" in found) throw new Error(`This doesn't look like the pincode directory: no ${found.missing.join(", ")} column. Columns found: ${parsed.header.join(", ")}`);

  const rows = new Map<string, PincodeRow>();
  const skipped = new Map<string, number>();
  for (const r of parsed.rows) {
    const row = toPincodeRow(r.cells, found.cols);
    if ("skip" in row) skipped.set(row.skip, (skipped.get(row.skip) ?? 0) + 1);
    else rows.set(`${row.pincode}|${row.office}`, row); // the same office listed twice: keep one
  }
  if (!rows.size) throw new Error("No usable rows: nothing was changed.");

  const list = [...rows.values()];
  await db.$transaction(async (tx) => {
    await tx.pincodeArea.deleteMany({});
    for (let i = 0; i < list.length; i += 2000) await tx.pincodeArea.createMany({ data: list.slice(i, i + 2000) });
  }, { timeout: 600_000 });

  const pins = new Set(list.map((r) => r.pincode)).size;
  console.log(`Loaded ${list.length.toLocaleString("en-IN")} post offices for ${pins.toLocaleString("en-IN")} pincodes.`);
  for (const [why, n] of skipped) console.log(`  skipped ${n.toLocaleString("en-IN")}: ${why}`);
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
