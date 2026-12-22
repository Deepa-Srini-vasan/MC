import { getStoreContent, trackingConfig } from "@/lib/content/storeContent";
import { Analytics } from "./Analytics";

/** Storefront-only: cookie banner and (after consent) GA4 / Meta Pixel. */
export async function StoreAnalytics() {
  return <Analytics config={trackingConfig(await getStoreContent())} />;
}
