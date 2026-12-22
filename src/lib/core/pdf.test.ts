import { test } from "node:test";
import assert from "node:assert/strict";
import { PdfDoc, fit, pdfSafe, textWidth } from "@/lib/core/pdf";

test("PDF output is a valid one-page document with a working xref", () => {
  const d = new PdfDoc();
  d.text(36, 36, "Invoice (NFZ-1) ₹499 – ragi", { bold: true });
  d.line(36, 50, 500, 50);
  const b = d.toBuffer().toString("latin1");
  assert.ok(b.startsWith("%PDF-1.4"));
  assert.ok(b.trimEnd().endsWith("%%EOF"));
  assert.match(b, /\/Count 1/);
  assert.match(b, /\(Invoice \\\(NFZ-1\\\) Rs\. 499 - ragi\) Tj/);
  const xref = Number(b.match(/startxref\n(\d+)/)![1]);
  assert.equal(b.slice(xref, xref + 4), "xref");
  // Every object offset in the xref points at "N 0 obj".
  const offsets = [...b.slice(xref).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
  offsets.forEach((o, i) => assert.equal(b.slice(o, o + `${i + 1} 0 obj`.length), `${i + 1} 0 obj`));
});

test("text helpers", () => {
  assert.equal(pdfSafe("வணக்கம் Ragi"), "??????? Ragi");
  assert.equal(textWidth("0000", 10), 22.24);
  assert.ok(fit("A very long product name that will not fit", 60, 9).endsWith("..."));
  assert.equal(fit("Short", 100, 9), "Short");
});
