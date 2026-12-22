/**
 * E-invoice (IRN) and e-way bill files in the government's JSON formats (QA-071), built from the same
 * tax lines as the GST invoice (src/lib/finance/tax.ts). Staff download them from the admin order page and upload
 * them on einvoice1.gst.gov.in (bulk generation tool / JSON upload) and ewaybillgst.gov.in (bulk upload),
 * then type the IRN and e-way bill number back into the order.
 *
 * Generating them straight through an API needs a GSP account (e.g. Masters India, ClearTax, IRIS): each
 * GSP has its own login, so that part waits for the client's choice. These files are what those APIs take.
 *
 * Pure: no database, so it can be tested.
 */
import { GST_STATE_CODES } from "@/lib/finance/gstin";

type TaxLineLike = { description: string; variantLabel: string; hsn: string; qty: number; rate: number; taxable: number; cgst: number; sgst: number; igst: number; gross: number; key: string };
export type Party = { gstin: string | null; name: string; line1: string; line2?: string | null; city: string; state: string; pincode: string; phone?: string | null };

const STATE_CODE = Object.fromEntries(Object.entries(GST_STATE_CODES).map(([code, name]) => [name.toLowerCase(), code]));
export const stateCode = (state: string) => STATE_CODE[state.trim().toLowerCase()] ?? null;
const r2 = (paise: number) => Math.round(paise) / 100;
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const ddmmyyyy = (d: Date) => {
  const ist = new Date(d.getTime() + 330 * 60_000);
  return `${String(ist.getUTCDate()).padStart(2, "0")}/${String(ist.getUTCMonth() + 1).padStart(2, "0")}/${ist.getUTCFullYear()}`;
};
/** Services (shipping charges, gift wrap) carry a SAC code starting 99. */
const isService = (hsn: string) => hsn.startsWith("99");
const cut = (s: string, n: number) => s.slice(0, n);

/** Why a document can't be made yet (missing GSTIN, unknown state…); empty when ready. */
export function gstDocProblems(seller: Party, buyer: Party, kind: "einvoice" | "ewaybill") {
  const p: string[] = [];
  if (!seller.gstin) p.push("Add the store's GSTIN (Admin → Store info → Legal & bank details)");
  if (!stateCode(seller.state)) p.push(`Unknown seller state "${seller.state}" (SHIP_FROM_STATE)`);
  if (!/^[1-9]\d{5}$/.test(seller.pincode)) p.push("Set the warehouse pincode (SHIP_FROM_PINCODE)");
  if (!stateCode(buyer.state)) p.push(`Unknown delivery state "${buyer.state}"`);
  if (kind === "einvoice" && !buyer.gstin) p.push("E-invoices are only for buyers with a GSTIN (B2B)");
  return p;
}

type Doc = { number: string; date: Date; lines: TaxLineLike[] };

/** NIC e-invoice schema 1.1, one invoice. */
export function einvoiceJson(doc: Doc, seller: Party, buyer: Party) {
  const items = doc.lines.map((l, i) => {
    const tot = r2(l.taxable);
    return {
      SlNo: String(i + 1),
      PrdDesc: cut(`${l.description}${l.variantLabel ? ` ${l.variantLabel}` : ""}`, 300),
      IsServc: isService(l.hsn) ? "Y" : "N",
      HsnCd: l.hsn,
      Qty: l.qty,
      Unit: isService(l.hsn) ? "OTH" : "NOS",
      UnitPrice: r3(tot / l.qty),
      TotAmt: tot,
      Discount: 0,
      AssAmt: tot,
      GstRt: l.rate,
      IgstAmt: r2(l.igst),
      CgstAmt: r2(l.cgst),
      SgstAmt: r2(l.sgst),
      TotItemVal: r2(l.gross),
    };
  });
  const sum = (k: "AssAmt" | "CgstAmt" | "SgstAmt" | "IgstAmt" | "TotItemVal") => r2(Math.round(items.reduce((s, x) => s + x[k] * 100, 0)));
  const party = (p: Party) => ({
    Gstin: p.gstin!, LglNm: cut(p.name, 100), Addr1: cut(p.line1, 100), ...(p.line2 ? { Addr2: cut(p.line2, 100) } : {}),
    Loc: cut(p.city, 50), Pin: Number(p.pincode), Stcd: stateCode(p.state)!, ...(p.phone ? { Ph: p.phone } : {}),
  });
  return {
    Version: "1.1",
    TranDtls: { TaxSch: "GST", SupTyp: "B2B", RegRev: "N", IgstOnIntra: "N" },
    DocDtls: { Typ: "INV", No: doc.number, Dt: ddmmyyyy(doc.date) },
    SellerDtls: party(seller),
    BuyerDtls: { ...party(buyer), Pos: stateCode(buyer.state)! },
    ItemList: items,
    ValDtls: { AssVal: sum("AssAmt"), CgstVal: sum("CgstAmt"), SgstVal: sum("SgstAmt"), IgstVal: sum("IgstAmt"), TotInvVal: sum("TotItemVal") },
  };
}

/**
 * E-way bill bulk-upload file (Part A). Distance 0 lets the portal work it out from the two pincodes;
 * the vehicle or transporter (Part B) is added on the portal when the goods are handed over.
 * Goods only: shipping and gift-wrap lines are part of the invoice value, not items.
 */
export function ewayBillJson(doc: Doc, seller: Party, buyer: Party) {
  const goods = doc.lines.filter((l) => !isService(l.hsn));
  const other = doc.lines.filter((l) => isService(l.hsn)).reduce((s, l) => s + l.gross, 0);
  const sum = (k: "taxable" | "cgst" | "sgst" | "igst" | "gross") => goods.reduce((s, l) => s + l[k], 0);
  const from = stateCode(seller.state)!, to = stateCode(buyer.state)!;
  return {
    version: "1.0.0621",
    billLists: [{
      userGstin: seller.gstin!,
      supplyType: "O", subSupplyType: 1, subSupplyDesc: "", docType: "INV", docNo: doc.number, docDate: ddmmyyyy(doc.date),
      fromGstin: seller.gstin!, fromTrdName: cut(seller.name, 100), fromAddr1: cut(seller.line1, 120), fromAddr2: cut(seller.line2 ?? "", 120),
      fromPlace: cut(seller.city, 50), fromPincode: Number(seller.pincode), actFromStateCode: Number(from), fromStateCode: Number(from),
      toGstin: buyer.gstin || "URP", toTrdName: cut(buyer.name, 100), toAddr1: cut(buyer.line1, 120), toAddr2: cut(buyer.line2 ?? "", 120),
      toPlace: cut(buyer.city, 50), toPincode: Number(buyer.pincode), actToStateCode: Number(to), toStateCode: Number(to),
      transactionType: 1,
      totalValue: r2(sum("taxable")), cgstValue: r2(sum("cgst")), sgstValue: r2(sum("sgst")), igstValue: r2(sum("igst")),
      cessValue: 0, cessNonAdvolValue: 0, otherValue: r2(other), totInvValue: r2(sum("gross") + other),
      transporterId: "", transporterName: "", transDocNo: "", transMode: "1", transDistance: "0", transDocDate: "", vehicleNo: "", vehicleType: "R",
      itemList: goods.map((l, i) => ({
        itemNo: i + 1, productName: cut(l.description, 100), productDesc: cut(`${l.description} ${l.variantLabel}`.trim(), 100),
        hsnCode: Number(l.hsn), quantity: l.qty, qtyUnit: "NOS", taxableAmount: r2(l.taxable),
        sgstRate: l.sgst ? l.rate / 2 : 0, cgstRate: l.cgst ? l.rate / 2 : 0, igstRate: l.igst ? l.rate : 0, cessRate: 0, cessNonAdvol: 0,
      })),
    }],
  };
}
