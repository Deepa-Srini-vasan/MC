import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { db } from "@/lib/core/db";
import { readSession, isStaff } from "@/lib/auth/auth";
import { rupees } from "@/lib/core/money";
import { isIntraState } from "@/lib/finance/tax";
import { GST_STATE_CODES } from "@/lib/finance/gstin";
import { getStoreContent } from "@/lib/content/storeContent";
import { CN_REASON_LABEL, parseCreditLines, rupeesInWords } from "@/lib/finance/creditNotes";
import { getStoreLegal } from "@/lib/content/storeContent";
import { PrintButton } from "../../[number]/PrintButton";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Credit note", robots: { index: false } };

const r2 = (p: number) => rupees(p, { decimals: true });
const STATE_CODE = Object.fromEntries(Object.entries(GST_STATE_CODES).map(([code, name]) => [name.toLowerCase(), code]));

export default async function CreditNotePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await readSession();
  if (!s) notFound();
  // Same access as the invoice: staff, the customer who ordered, or their business's team members.
  const member = isStaff(s.role) ? null : await db.businessMember.findUnique({ where: { userId: s.uid } });
  const owned = isStaff(s.role) ? null : await db.businessAccount.findUnique({ where: { userId: s.uid } });
  const businessId = owned?.id ?? member?.businessId;
  const cn = await db.creditNote.findFirst({
    where: { id, ...(isStaff(s.role) ? {} : { order: { OR: [{ userId: s.uid }, ...(businessId ? [{ businessId }] : [])] } }) },
    include: { order: { include: { business: true } } },
  });
  if (!cn) notFound();
  const o = cn.order;
  const ret = cn.returnId ? await db.returnRequest.findUnique({ where: { id: cn.returnId }, select: { number: true } }) : null;
  const content = await getStoreContent();
  const gstin = (await getStoreLegal()).gstin;
  const lines = parseCreditLines(cn.lines);
  const intra = lines.some((l) => l.igstPaise > 0) ? false : lines.some((l) => l.cgstPaise + l.sgstPaise > 0) ? true : isIntraState(o.shipState);
  const sum = (k: "taxablePaise" | "cgstPaise" | "sgstPaise" | "igstPaise" | "grossPaise") => lines.reduce((t, l) => t + l[k], 0);
  const pos = `${STATE_CODE[o.shipState.toLowerCase()] ?? ""}${STATE_CODE[o.shipState.toLowerCase()] ? " - " : ""}${o.shipState}`;

  return (
    <div className="mx-auto max-w-4xl bg-white p-6 text-sm text-ink print:p-0 sm:p-10">
      <div className="mb-6 flex justify-end print:hidden"><PrintButton /></div>
      <header className="flex flex-wrap justify-between gap-6 border-b-2 border-ink pb-4">
        <div>
          <h1 className="text-xl font-bold">MM Nutri Foodzee Pvt Ltd</h1>
          <p>{content.address || "Tiruchengode, Namakkal, Tamil Nadu"}</p>
          <p>GSTIN: <span className="font-mono">{gstin || "[to be added]"}</span></p>
        </div>
        <div className="text-right">
          <p className="text-lg font-bold">CREDIT NOTE</p>
          <p>Credit note no: <b className="font-mono">{cn.number}</b></p>
          <p>Date: {cn.createdAt.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })}</p>
          <p>Against invoice: <b>{o.number}</b> dated {o.createdAt.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })}</p>
          <p>Place of supply: {pos}</p>
        </div>
      </header>
      <section className="grid gap-4 border-b border-line py-4 sm:grid-cols-2">
        <div>
          <p className="text-xs font-semibold uppercase text-ink-soft">Issued to</p>
          {o.business && o.business.businessName !== o.shipName && <p className="font-semibold">{o.business.businessName}</p>}
          <p className="font-semibold">{o.shipName}</p>
          <p>{o.shipLine1}{o.shipLine2 ? `, ${o.shipLine2}` : ""}</p>
          <p>{o.shipCity}, {o.shipState} {o.shipPincode}</p>
          {o.gstin ? <p>GSTIN: <span className="font-mono">{o.gstin}</span></p> : <p className="text-ink-soft">Unregistered (no GSTIN)</p>}
        </div>
        <div className="sm:text-right">
          <p className="text-xs font-semibold uppercase text-ink-soft">Reason</p>
          <p className="font-semibold">{CN_REASON_LABEL[cn.reason] ?? cn.reason}{ret ? ` · return ${ret.number}` : ""}</p>
          {cn.note && <p className="text-ink-soft">{cn.note}</p>}
          <p className="mt-1 text-xs text-ink-soft">Original payment: {o.paymentMethod === "COD" ? "Cash on delivery" : o.paymentMethod === "WALLET" ? "Store wallet" : o.paymentMethod === "ONLINE" ? "Online" : o.paymentMethod}{o.walletPaise > 0 ? ` · paid from store wallet ${r2(o.walletPaise)}` : ""}</p>
          <p className="text-xs text-ink-soft">Reverse charge: No</p>
        </div>
      </section>
      <div className="overflow-x-auto">
        <table className="mt-4 w-full min-w-[640px] border-collapse">
          <thead>
            <tr className="border-b border-ink text-left text-xs uppercase">
              <th className="py-2">Item</th><th>HSN/SAC</th><th className="text-right">Qty</th>
              <th className="text-right">Taxable value</th><th className="text-right">GST %</th>
              {intra ? (<><th className="text-right">CGST</th><th className="text-right">SGST</th></>) : <th className="text-right">IGST</th>}
              <th className="text-right">Total</th>
            </tr>
          </thead>
          <tbody className="tnum">
            {lines.map((l, i) => (
              <tr key={`${l.key}-${i}`} className="border-b border-line align-top">
                <td className="py-2">{l.description}{l.qty === 0 && <span className="block text-xs text-ink-soft">Value adjustment (no goods returned)</span>}</td>
                <td>{l.hsn}</td><td className="text-right">{l.qty || "—"}</td>
                <td className="text-right">{r2(l.taxablePaise)}</td><td className="text-right">{l.gstRatePct}%</td>
                {intra ? (<><td className="text-right">{r2(l.cgstPaise)}</td><td className="text-right">{r2(l.sgstPaise)}</td></>) : <td className="text-right">{r2(l.igstPaise)}</td>}
                <td className="text-right">{r2(l.grossPaise)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <dl className="tnum ml-auto mt-4 grid max-w-xs gap-1">
        <div className="flex justify-between"><dt>Taxable value</dt><dd>{r2(sum("taxablePaise"))}</dd></div>
        {intra ? (<><div className="flex justify-between"><dt>CGST</dt><dd>{r2(sum("cgstPaise"))}</dd></div><div className="flex justify-between"><dt>SGST</dt><dd>{r2(sum("sgstPaise"))}</dd></div></>)
          : <div className="flex justify-between"><dt>IGST</dt><dd>{r2(sum("igstPaise"))}</dd></div>}
        <div className="flex justify-between border-t-2 border-ink pt-1 text-base font-bold"><dt>Credit note total</dt><dd>{r2(cn.totalPaise)}</dd></div>
      </dl>
      <p className="mt-3 text-right text-xs">{rupeesInWords(cn.totalPaise)}</p>
      <p className="mt-10 text-xs text-ink-soft">This is a computer-generated credit note issued under section 34 of the CGST Act, 2017, reducing the value and tax of invoice {o.number}. Amounts are inclusive of GST.</p>
    </div>
  );
}
