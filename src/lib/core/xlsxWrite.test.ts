import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { xlsx } from "@/lib/core/xlsxWrite";
import { readSheetFile } from "@/lib/core/sheetFile";

test("xlsx writer: a valid zip that our own reader reads back", async () => {
  const buf = xlsx([{ name: "P&L", rows: [["Account", "Amount"], ["Sales <goods>", 1234.5], ["Rent", -50]], widths: [30, 14] }]);
  const dir = mkdtempSync(join(tmpdir(), "xw-"));
  writeFileSync(join(dir, "t.xlsx"), buf);
  execFileSync("unzip", ["-tq", "t.xlsx"], { cwd: dir });
  const rows = await readSheetFile("t.xlsx", new Uint8Array(buf).buffer as ArrayBuffer);
  assert.deepEqual(rows, [["Account", "Amount"], ["Sales <goods>", "1234.5"], ["Rent", "-50"]]);
});
