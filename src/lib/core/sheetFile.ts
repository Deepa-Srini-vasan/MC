/**
 * Reads an order file a business uploads on the order sheet (QA-019): CSV / TXT, or the first sheet of an
 * Excel .xlsx file, unzipped with the browser's own DecompressionStream (no extra library). Returns plain
 * rows of cell text; orderLines() then finds the SKU and quantity columns.
 */
const MAX_BYTES = 2 * 1024 * 1024;

export async function readSheetFile(name: string, buf: ArrayBuffer): Promise<string[][]> {
  if (buf.byteLength > MAX_BYTES) throw new Error("too_big");
  if (/\.xlsx$/i.test(name)) return xlsxRows(buf);
  if (/\.xls$/i.test(name)) throw new Error("old_excel");
  return csvRows(new TextDecoder().decode(buf));
}

export function csvRows(text: string): string[][] {
  const lines = text.replace(/^﻿/, "").split(/\r?\n/).filter((l) => l.trim());
  const head = (lines[0] ?? "").replace(/"[^"]*"/g, "");
  const delim = [",", "\t", ";"].sort((a, b) => head.split(b).length - head.split(a).length)[0];
  return lines.map((l) => splitCsvLine(l, delim));
}

/** One CSV line into cells; a quoted cell may hold the delimiter ("11,800.00") and doubled quotes (""). */
function splitCsvLine(line: string, delim: string): string[] {
  const out: string[] = [];
  let cell = "", quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && !cell.trim()) { quoted = true; cell = ""; }
    else if (ch === delim) { out.push(cell.trim()); cell = ""; }
    else cell += ch;
  }
  out.push(cell.trim());
  return out;
}

const HEAD_SKU = /^(sku|skucode|itemcode|productcode|code)$/;
const HEAD_QTY = /^(qty|quantity|cases|noofcases|units|order|orderqty)$/;
const norm = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");

/** "SKU, cases" lines from the rows: uses SKU / Cases headings if there are any, else columns A and B. */
export function orderLines(rows: string[][]): string[] {
  let skuCol = 0, qtyCol = 1, start = 0;
  const head = rows[0]?.map(norm) ?? [];
  const s = head.findIndex((h) => HEAD_SKU.test(h));
  const q = head.findIndex((h) => HEAD_QTY.test(h));
  if (s >= 0) { skuCol = s; qtyCol = q >= 0 ? q : s === 0 ? 1 : 0; start = 1; }
  return rows.slice(start).filter((r) => r[skuCol]?.trim()).map((r) => `${r[skuCol].trim()}, ${(r[qtyCol] ?? "").trim().replace(/\.0+$/, "")}`);
}

/* ---------- minimal .xlsx (zip + XML) reader ---------- */

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function unzip(buf: ArrayBuffer, want: (name: string) => boolean): Promise<Map<string, string>> {
  const b = new Uint8Array(buf), v = new DataView(buf), out = new Map<string, string>();
  let eocd = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) if (v.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error("bad_file");
  let p = v.getUint32(eocd + 16, true);
  const count = v.getUint16(eocd + 10, true);
  for (let n = 0; n < count; n++) {
    if (v.getUint32(p, true) !== 0x02014b50) throw new Error("bad_file");
    const method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true);
    const nameLen = v.getUint16(p + 28, true), extra = v.getUint16(p + 30, true), comment = v.getUint16(p + 32, true), local = v.getUint32(p + 42, true);
    const name = new TextDecoder().decode(b.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extra + comment;
    if (!want(name)) continue;
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    const raw = b.subarray(start, start + size);
    const data = method === 0 ? raw : method === 8 ? await inflate(raw) : null;
    if (data) out.set(name, new TextDecoder().decode(data));
  }
  return out;
}

const unxml = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

/** Cells of the first worksheet, from sheet XML and shared strings XML. Exported for tests. */
export function sheetXmlRows(sheet: string, shared: string): string[][] {
  const strings = [...shared.matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => unxml([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join("")));
  const rows: string[][] = [];
  for (const r of sheet.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
    const row: string[] = [];
    for (const c of r[1].matchAll(/<c ([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ref = /r="([A-Z]+)\d+"/.exec(c[1])?.[1] ?? "";
      const col = [...ref].reduce((s, ch) => s * 26 + ch.charCodeAt(0) - 64, 0) - 1;
      const type = /t="(\w+)"/.exec(c[1])?.[1];
      const val = /<v>([\s\S]*?)<\/v>/.exec(c[2] ?? "")?.[1] ?? /<t[^>]*>([\s\S]*?)<\/t>/.exec(c[2] ?? "")?.[1] ?? "";
      row[col < 0 ? row.length : col] = type === "s" ? strings[Number(val)] ?? "" : unxml(val);
    }
    rows.push(Array.from(row, (x) => x ?? ""));
  }
  return rows;
}

async function xlsxRows(buf: ArrayBuffer): Promise<string[][]> {
  const files = await unzip(buf, (n) => n === "xl/sharedStrings.xml" || /^xl\/worksheets\/sheet\d+\.xml$/.test(n));
  const first = [...files.keys()].filter((k) => k.startsWith("xl/worksheets/")).sort((a, b) => parseInt(a.replace(/\D/g, "")) - parseInt(b.replace(/\D/g, "")))[0];
  if (!first) throw new Error("bad_file");
  return sheetXmlRows(files.get(first)!, files.get("xl/sharedStrings.xml") ?? "");
}
