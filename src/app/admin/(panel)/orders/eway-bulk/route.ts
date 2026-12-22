import { requireStaff } from "@/lib/auth/auth";
import { db } from "@/lib/core/db";
import { getSettings } from "@/lib/core/settings";
import { getStoreLegal, LEGAL_ENTITY } from "@/lib/content/storeContent";
import { pickupAddress } from "@/lib/shipping/courier/config";
import { orderTaxLines } from "@/lib/finance/tax";
import { ewayBillJson, gstDocProblems, type Party } from "@/lib/finance/gstDocs";
import { logActivity } from "@/lib/core/audit";

export const dynamic = "force-dynamic";

const text = (s: string, status = 409) => new Response(s, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });

/**
 * One e-way bill JSON for several selected orders, for the portal's bulk upload
 * (ewaybillgst.gov.in → e-Waybill → Generate Bulk). Vehicle / transporter (Part B) is added on the portal.
 * If any order can't go in the file, nothing is downloaded and the reasons are listed.
 */
export async function GET(req: Request) {
  const staff = await requireStaff("orders");
  if (!staff || staff.mustChangePassword) return text("Not allowed", 403);
  const ids = [...new Set(new URL(req.url).searchParams.getAll("ids"))].slice(0, 100);
  if (!ids.length) return text("Tick the orders first (up to 100).", 400);
  const orders = await db.order.findMany({ where: { id: { in: ids } }, include: { business: true, items: { include: { allocations: { include: { batch: true } } } } }, orderBy: { createdAt: "asc" } });
  const [settings, legal] = await Promise.all([getSettings(), getStoreLegal()]);
  const from = pickupAddress();
  const seller: Party = { gstin: legal.gstin || null, name: LEGAL_ENTITY, line1: from.line1, city: from.city, state: from.state, pincode: from.pincode, phone: from.phone };
  const problems: string[] = [];
  const bills: ReturnType<typeof ewayBillJson>["billLists"] = [];
  for (const o of orders) {
    if (o.status === "PENDING_PAYMENT" || o.status === "CANCELLED") { problems.push(`${o.number}: no invoice (${o.status === "CANCELLED" ? "cancelled" : "not paid"})`); continue; }
    if (o.ewayBillNo) { problems.push(`${o.number}: already has e-way bill ${o.ewayBillNo}`); continue; }
    const buyer: Party = { gstin: o.gstin, name: o.business?.businessName ?? o.shipName, line1: o.shipLine1, line2: o.shipLine2, city: o.shipCity, state: o.shipState, pincode: o.shipPincode };
    const p = gstDocProblems(seller, buyer, "ewaybill");
    if (p.length) { problems.push(...p.map((x) => `${o.number}: ${x}`)); continue; }
    bills.push(...ewayBillJson({ number: o.number, date: o.createdAt, lines: orderTaxLines(o, settings.shippingGstPct).lines }, seller, buyer).billLists);
  }
  if (orders.length < ids.length) problems.push(`${ids.length - orders.length} selected order(s) no longer exist`);
  if (problems.length) return text(`Can't make the bulk e-way bill file yet. Untick these orders or fix them, then try again:\n- ${[...new Set(problems)].join("\n- ")}`);
  await logActivity(staff.phone, "orders", "downloaded bulk e-way bill JSON", { detail: orders.map((o) => o.number).join(", ").slice(0, 500) });
  const day = new Date().toISOString().slice(0, 10);
  return new Response(JSON.stringify({ version: "1.0.0621", billLists: bills }, null, 2), {
    headers: { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": `attachment; filename="ewaybills_${bills.length}_${day}.json"`, "Cache-Control": "no-store" },
  });
}
