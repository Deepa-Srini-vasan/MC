"use server";

import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/auth/auth";
import { logActivity } from "@/lib/core/audit";
import { notifyBackInStock } from "@/lib/catalog/backInStock";

type Result = { error?: string; ok?: string };

/** Sends back-in-stock messages now for every waiting request whose pack is on sale again. */
export async function sendBackInStockNow(_prev: Result | undefined, _fd: FormData): Promise<Result> {
  const u = await requireStaff("inventory");
  if (!u || u.mustChangePassword) return { error: "You don't have access to inventory" };
  try {
    const r = await notifyBackInStock();
    revalidatePath("/admin/stock-alerts");
    if (!r.messages) return { ok: "Nothing to send: none of the requested packs are back in stock yet." };
    await logActivity(u.phone, "inventory", "sent back-in-stock alerts", { detail: `${r.messages} messages · ${r.alerts} requests` });
    return { ok: `Sent ${r.messages} WhatsApp message${r.messages === 1 ? "" : "s"} covering ${r.alerts} request${r.alerts === 1 ? "" : "s"}.${r.more ? " More are waiting: press again to send the next batch." : ""}` };
  } catch (e) {
    console.error("back-in-stock send failed", e);
    return { error: "Couldn't send the messages. Please try again." };
  }
}
