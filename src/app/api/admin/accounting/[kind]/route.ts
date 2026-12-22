import { requireStaff } from "@/lib/auth/auth";
import { db } from "@/lib/core/db";
import { parseRange } from "@/lib/finance/reports";
import { toCsv } from "@/lib/core/csv";
import { CN_REASONS } from "@/lib/finance/creditNotes";
import { creditNoteRegister, loadAccountingData, salesRegister, tallyXml, zohoBills, zohoCreditNotes, zohoInvoices } from "@/lib/finance/accountingExport";
import { logActivity } from "@/lib/core/audit";

/**
 * Accounting downloads for a date range (Indian time): ?from=YYYY-MM-DD&to=YYYY-MM-DD
 * tally (XML; &masters=1 adds ledger masters, &receipts=1 adds receipt vouchers), zoho-invoices,
 * zoho-credit-notes, zoho-bills, sales-register, credit-notes (&reason=RETURN|REFUND|… to filter).
 */
export async function GET(req: Request, { params }: { params: Promise<{ kind: string }> }) {
  const staff = await requireStaff("reports");
  if (!staff || staff.mustChangePassword) return new Response("Not allowed", { status: 403 });
  const { kind } = await params;
  const sp = Object.fromEntries(new URL(req.url).searchParams);
  const range = { ...parseRange(sp), channel: "ALL" as const };
  const suffix = `${range.from}_to_${range.to}`;
  const known = ["tally", "zoho-invoices", "zoho-credit-notes", "zoho-bills", "sales-register", "credit-notes"];
  if (!known.includes(kind)) return new Response("Unknown export", { status: 404 });

  const data = await loadAccountingData(range, { receipts: kind === "tally" && sp.receipts === "1" });
  const reason = (CN_REASONS as readonly string[]).includes(sp.reason ?? "") ? sp.reason : null;
  if (reason) data.creditNotes = data.creditNotes.filter((n) => n.c.reason === reason);
  await logActivity(staff.phone, "reports", "downloaded accounting export", { target: kind, detail: `${range.from} to ${range.to}${reason ? ` · ${reason}` : ""}` });

  if (kind === "tally") {
    const xml = tallyXml(data, { masters: sp.masters === "1", company: (sp.company ?? "").trim().slice(0, 100) || undefined });
    return new Response(xml, {
      headers: {
        "Content-Type": "application/xml; charset=utf-8",
        "Content-Disposition": `attachment; filename="nutri-foodzee_tally_${suffix}.xml"`,
        "Cache-Control": "private, no-store",
      },
    });
  }

  let table: { header: string[]; rows: (string | number | null)[][] };
  switch (kind) {
    case "zoho-invoices": table = zohoInvoices(data); break;
    case "zoho-credit-notes": table = zohoCreditNotes(data); break;
    case "zoho-bills": table = zohoBills(data); break;
    case "sales-register": {
      const byOrder = new Map<string, string[]>();
      // Every credit note on these invoices, whenever issued.
      const all = await db.creditNote.findMany({ where: { orderId: { in: data.invoices.map((i) => i.o.id) } }, select: { orderId: true, number: true }, orderBy: { createdAt: "asc" } });
      for (const c of all) byOrder.set(c.orderId, [...(byOrder.get(c.orderId) ?? []), c.number]);
      table = salesRegister(data, byOrder);
      break;
    }
    default: table = creditNoteRegister(data);
  }
  return new Response(toCsv(table.header, table.rows), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="nutri-foodzee_${kind}${reason ? `-${reason.toLowerCase()}` : ""}_${suffix}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
