import Link from "next/link";
import { pageGuard } from "../../guard";
import { OfferForm } from "../OfferForm";
import { offerFormOptions, ymd } from "../data";

export const metadata = { title: "New offer" };

export default async function NewOffer() {
  await pageGuard("coupons");
  const options = await offerFormOptions();
  return (
    <div className="grid max-w-4xl gap-6">
      <div>
        <Link href="/admin/offers" className="text-sm text-leaf-700 underline">← All offers</Link>
        <h1 className="text-2xl font-bold">New offer</h1>
      </div>
      <OfferForm
        options={options}
        minDate={ymd(new Date())}
        initial={{
          name: "", label: "", type: "BUY_X_GET_Y", value: 0, maxDiscountPaise: null, minCartPaise: 0, appliesTo: "CATEGORY", targetIds: [],
          buyQty: 2, getQty: 1, giftVariantId: null, stackWithCoupon: true, firstOrderOnly: false, tiers: [], priority: 0, usageLimit: null,
          usedCount: 0, startsAt: "", endsAt: "", isActive: false, showCountdown: false,
        }}
      />
    </div>
  );
}
