import { NextResponse } from "next/server";
import { db } from "@/lib/core/db";
import { currentUser } from "@/lib/auth/auth";
import { redirectTo } from "@/lib/core/http";
import { notifyReturn } from "@/lib/orders/returns";

/** Customer withdraws their own request while it is still waiting for review. */
export async function POST(req: Request) {
  const user = await currentUser();
  const fd = await req.formData().catch(() => null);
  const id = String(fd?.get("id") ?? "");
  const r = user && id ? await db.returnRequest.findFirst({ where: { id, userId: user.id }, include: { order: { select: { id: true, number: true, status: true, shipPhone: true } } } }) : null;
  if (!r) return NextResponse.json({ error: "Request not found", code: "return_request_not_found" }, { status: 404 });
  const back = `/order/${encodeURIComponent(r.order.number)}`;
  // Only while nobody has acted on it yet; the conditional update guards against a race with staff.
  const res = await db.returnRequest.updateMany({ where: { id: r.id, status: "REQUESTED" }, data: { status: "CANCELLED" } });
  if (res.count !== 1) return redirectTo(`${back}?error=return-cancel`);
  await db.orderEvent.create({ data: { orderId: r.order.id, status: r.order.status, actor: "customer", note: `Return request ${r.number} cancelled by customer` } });
  await notifyReturn({ number: r.number, orderNumber: r.order.number, phone: r.order.shipPhone }, "CANCELLED");
  return redirectTo(`${back}#returns`);
}
