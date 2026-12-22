import { readSession, isStaff } from "@/lib/auth/auth";
import { isFirstOrderFor } from "@/lib/marketing/offers";
import { getStoreContent, getWelcomePopup, trackingConfig } from "@/lib/content/storeContent";
import { popupCouponLive } from "@/lib/marketing/welcomePopup";
import { WelcomePopupDialog } from "./WelcomePopupDialog";

/**
 * First-order welcome pop-up, mounted by the storefront layouts. Shown only to visitors who
 * aren't signed in, or signed-in customers with no orders yet. Cheap when off: the settings
 * come from the same cached query as the header's store info, the session is just the cookie,
 * and the order count runs only for signed-in visitors while the pop-up is on.
 */
export async function WelcomePopup() {
  const p = await getWelcomePopup();
  if (!p.on || !p.couponCode) return null;
  const session = await readSession();
  // Staff browsing the store shouldn't be interrupted on every visit; check the pop-up in a private window.
  if (session && isStaff(session.role)) return null;
  const isFirstTimer = !session || (await isFirstOrderFor(session.uid));
  if (!isFirstTimer) return null;
  if (!(await popupCouponLive(p.couponCode))) return null;
  const consentNeeded = !!trackingConfig(await getStoreContent());
  return (
    <WelcomePopupDialog
      headline={p.headline}
      text={p.text}
      code={p.couponCode}
      image={p.image || null}
      delaySeconds={p.delaySeconds}
      againAfterDays={p.againAfterDays}
      consentNeeded={consentNeeded}
    />
  );
}
