import { BANNER_COLORS, CONTENT_DEFAULTS, getGrievanceOfficer, getStoreContent, getStoreLegal, getWelcomePopup, legalKey } from "@/lib/content/storeContent";
import { GrievanceForm } from "./GrievanceForm";
import { OrderAlertsForm } from "./OrderAlertsForm";
import { getOrderAlertSettings } from "@/lib/orders/orderAlerts";
import { LegalForm } from "./LegalForm";
import { db } from "@/lib/core/db";
import { couponIsLive } from "@/lib/marketing/welcomePopup";
import { WelcomePopupForm } from "./WelcomePopupForm";
import { pageGuard } from "../guard";
import { ContentForm } from "./ContentForm";

export const metadata = { title: "Store info & banner" };

export default async function ContentPage() {
  await pageGuard("settings");
  const [c, popup, officer, legal, savedGstin, coupons, alerts] = await Promise.all([getStoreContent(), getWelcomePopup(), getGrievanceOfficer(), getStoreLegal(), db.setting.findUnique({ where: { key: legalKey("gstin") } }), db.coupon.findMany({ where: { isActive: true }, orderBy: { code: "asc" } }), getOrderAlertSettings()]);
  const now = new Date();
  const liveCoupons = coupons.filter((x) => couponIsLive(x, now)).map((x) => ({ code: x.code, description: x.description }));
  const colors = Object.entries(BANNER_COLORS).map(([value, v]) => ({ value, label: v.label, className: v.className }));
  return (
    <div className="grid max-w-3xl gap-5">
      <div>
        <h1 className="page-title">Store info & banner</h1>
        <p className="mt-1 text-sm text-ink-soft">Contact details customers see, an optional announcement at the top of the store, and the welcome pop-up for first-time shoppers. Changes show on the storefront as soon as you save.</p>
      </div>
      <ContentForm values={c} colors={colors} defaultAddress={CONTENT_DEFAULTS.address} />
      <WelcomePopupForm values={popup} coupons={liveCoupons} />
      <LegalForm values={legal} gstinFromEnv={!savedGstin?.value && !!legal.gstin} />
      <GrievanceForm values={officer} />
      <OrderAlertsForm values={alerts} />
    </div>
  );
}
