import { NextResponse } from "next/server";
import { db } from "@/lib/core/db";
import { siteUrl } from "@/lib/core/site";
import { tagLink } from "@/lib/marketing/utm";
import { couponIsLive } from "@/lib/marketing/welcomePopup";
import { PARTNER_CODE_COOKIE, PARTNER_CODE_MAX_AGE } from "@/lib/core/cookieList";
import { AFFILIATE_CODE_RE, cleanCode } from "@/lib/marketing/affiliateRules";

/**
 * A partner's share link: /r/PRIYA10 → the home page, with the code remembered for checkout (mc_code,
 * 7 days) and the visit tagged utm_source=partner / utm_campaign=<code> for Reports → Sales by campaign.
 * Only codes of active partners with a live coupon are remembered; anything else just goes home.
 * The order is credited to the partner only if the customer keeps the code at checkout.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ code: string }> }) {
  const code = cleanCode(decodeURIComponent((await params).code ?? "")).slice(0, 20);
  const home = `${siteUrl()}/`;
  if (!AFFILIATE_CODE_RE.test(code)) return NextResponse.redirect(home, 302);
  const a = await db.affiliate.findFirst({ where: { isActive: true, coupon: { code } }, select: { coupon: true } }).catch(() => null);
  if (!a || !couponIsLive(a.coupon)) return NextResponse.redirect(home, 302);
  const res = NextResponse.redirect(tagLink(home, { source: "partner", medium: "affiliate", campaign: code.toLowerCase() }, siteUrl()), 302);
  // Readable by the page so "Remove" at checkout can forget it; holds only the public code.
  res.cookies.set(PARTNER_CODE_COOKIE, code, { maxAge: PARTNER_CODE_MAX_AGE, path: "/", sameSite: "lax", secure: process.env.NODE_ENV === "production" });
  res.headers.set("Cache-Control", "no-store");
  res.headers.set("X-Robots-Tag", "noindex");
  return res;
}
