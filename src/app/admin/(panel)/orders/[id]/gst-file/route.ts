import { requireStaff } from "@/lib/auth/auth";
import { db } from "@/lib/core/db";
import { getSettings } from "@/lib/core/settings";
import { getStoreLegal, LEGAL_ENTITY } from "@/lib/content/storeContent";
import { pickupAddress } from "@/lib/shipping/courier/config";
import { orderTaxLines } from "@/lib/finance/tax";
import { einvoiceJson, ewayBillJson, gstDocProblems, type Party } from "@/lib/finance/gstDocs";
import { logActivity } from "@/lib/core/audit";

export const dynamic = "force-dynamic";

/** E-invoice or e-way bill JSON for one order (?kind=einvoice|ewaybill), for upload on the government portal. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const staff = await requireStaff("orders");
  if (!staff || staff.mustChangePassword) return new Response("Not allowed", { status: 403 });
  const kind = new URL(req.url).searchParams.get("kind") === "einvoice" ? "einvoice" : "ewaybill";
  const { id } = await params;
  const o = await db.order.findUnique({ where: { id }, include: { business: true, items: { include: { allocations: { include: { batch: true } } } } } });
  if (!o) return new Response("Order not found", { status: 404 });
  if (o.status === "PENDING_PAYMENT" || o.status === "CANCELLED") return new Response("No invoice for this order yet", { status: 409 });
  const [settings, legal] = await Promise.all([getSettings(), getStoreLegal()]);
  const from = pickupAddress();
  const seller: Party = { gstin: legal.gstin || null, name: LEGAL_ENTITY, line1: from.line1, city: from.city, state: from.state, pincode: from.pincode, phone: from.phone };
  const buyer: Party = {
    gstin: o.gstin, name: o.business?.businessName ?? o.shipName, line1: o.shipLine1, line2: o.shipLine2, city: o.shipCity, state: o.shipState, pincode: o.shipPincode,
  };
  const problems = gstDocProblems(seller, buyer, kind);
  if (problems.length) return new Response(`Can't make this file yet:\n- ${problems.join("\n- ")}`, { status: 409, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  const doc = { number: o.number, date: o.createdAt, lines: orderTaxLines(o, settings.shippingGstPct).lines };
  const json = kind === "einvoice" ? [einvoiceJson(doc, seller, buyer)] : ewayBillJson(doc, seller, buyer);
  await logActivity(staff.phone, "orders", `downloaded ${kind === "einvoice" ? "e-invoice" : "e-way bill"} JSON`, { target: o.number, targetId: o.id });
  return new Response(JSON.stringify(json, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="${kind === "einvoice" ? "einvoice" : "ewaybill"}_${o.number}.json"`,
      "Cache-Control": "no-store",
    },
  });
}
