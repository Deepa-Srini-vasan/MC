import type { Metadata } from "next";
import { currentUser } from "@/lib/auth/auth";
import { db } from "@/lib/core/db";
import { INDIAN_STATES } from "@/lib/shipping/shipping";
import { getSettings } from "@/lib/core/settings";
import { emiConfigFrom } from "@/lib/payments/emi";
import { CheckoutClient } from "./CheckoutClient";
import { getT } from "@/i18n/server";
import { cookies } from "next/headers";
import { PARTNER_CODE_COOKIE } from "@/lib/core/cookieList";

export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("checkout.title"), robots: { index: false } };
}

export default async function CheckoutPage() {
  const [user, t, jar] = await Promise.all([currentUser(), getT(), cookies()]);
  // Code from a partner's share link (/r/<code>), filled in at checkout; the customer can remove it.
  const linkCode = /^[A-Z0-9]{4,20}$/.test(jar.get(PARTNER_CODE_COOKIE)?.value ?? "") ? jar.get(PARTNER_CODE_COOKIE)!.value : null;
  const [addresses, settings] = await Promise.all([
    user ? db.address.findMany({ where: { userId: user.id }, orderBy: { isDefault: "desc" } }) : Promise.resolve([]),
    getSettings(),
  ]);
  return (
    <div className="wrap py-10">
      <h1 className="mb-8 text-3xl font-bold">{t("checkout.title")}</h1>
      <CheckoutClient
        user={user ? { phone: user.phone, name: user.name, email: user.email } : null}
        addresses={addresses.map((a) => ({ id: a.id, name: a.name, phone: a.phone, line1: a.line1, line2: a.line2, city: a.city, state: a.state, pincode: a.pincode }))}
        states={INDIAN_STATES}
        giftWrap={{ enabled: settings.giftWrapEnabled > 0, feePaise: Math.max(0, settings.giftWrapPaise) }}
        linkCode={linkCode}
        emi={emiConfigFrom(settings)}
        guestCheckout={settings.guestCheckoutOn > 0}
        codOffered={settings.codMaxOrderPaise > 0}
      />
    </div>
  );
}
