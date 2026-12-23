"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "@/lib/core/db";
import { normalisePhone } from "@/lib/auth/auth";
import { TRACK_COOKIE } from "@/lib/core/cookieList";

/**
 * Checks order number + mobile, then remembers the match in a short-lived cookie so the
 * phone number never appears in the page address (browser history, shared links, logs).
 */
export async function trackOrder(fd: FormData) {
  const number = String(fd.get("number") ?? "").trim().toUpperCase().slice(0, 20);
  const phone = normalisePhone(String(fd.get("phone") ?? ""));
  if (!number) redirect("/track");
  const order = phone
    ? await db.order.findFirst({ where: { number, OR: [{ shipPhone: phone }, { user: { phone } }] }, select: { id: true } })
    : null;
  const jar = await cookies();
  if (order) jar.set(TRACK_COOKIE, order.id, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 60 * 60, path: "/" }); // "/" so /ta/track and the other languages get it too
  else jar.delete(TRACK_COOKIE);
  redirect(`/track?number=${encodeURIComponent(number)}${order ? "" : "&miss=1"}`);
}
