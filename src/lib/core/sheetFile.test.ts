import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { csvRows, orderLines, readSheetFile, sheetXmlRows } from "@/lib/core/sheetFile";

test("order file: CSV with headings, without, and tabs", () => {
  assert.deepEqual(orderLines(csvRows("Product,SKU,Cases\nRagi,NFZ-0001,10\nPasta,NFZ-0004,5\n")), ["NFZ-0001, 10", "NFZ-0004, 5"]);
  assert.deepEqual(orderLines(csvRows("NFZ-0001\t3\nNFZ-0002\t4")), ["NFZ-0001, 3", "NFZ-0002, 4"]);
});

test("order file: xlsx sheet XML with shared strings and numbers", () => {
  const shared = "<sst><si><t>SKU</t></si><si><t>Qty</t></si><si><t>NFZ-0001</t></si></sst>";
  const sheet = '<sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row><row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2"><v>12</v></c></row></sheetData>';
  assert.deepEqual(orderLines(sheetXmlRows(sheet, shared)), ["NFZ-0001, 12"]);
});

test("order file: a real zipped .xlsx is read", async () => {
  const dir = mkdtempSync(join(tmpdir(), "xlsx-"));
  mkdirSync(join(dir, "xl/worksheets"), { recursive: true });
  writeFileSync(join(dir, "xl/sharedStrings.xml"), "<sst><si><t>NFZ-0003</t></si></sst>");
  writeFileSync(join(dir, "xl/worksheets/sheet1.xml"), '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1"><v>7</v></c></row></sheetData></worksheet>');
  execFileSync("zip", ["-qr", "t.xlsx", "xl"], { cwd: dir });
  const buf = readFileSync(join(dir, "t.xlsx"));
  const rows = await readSheetFile("t.xlsx", buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  assert.deepEqual(orderLines(rows), ["NFZ-0003, 7"]);
});

test("csvRows: quoted cells keep commas and doubled quotes", () => {
  assert.deepEqual(csvRows('Date,Narration,Debit\n16/12/2026,"NEFT, rent ""Dec""","11,800.00"\n'), [["Date", "Narration", "Debit"], ["16/12/2026", 'NEFT, rent "Dec"', "11,800.00"]]);
});
