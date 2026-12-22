import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { db } from "@/lib/core/db";
import { currentUser } from "@/lib/auth/auth";
import { getSettings } from "@/lib/core/settings";
import { addressChangeBlock, sameState } from "@/lib/orders/orderSelfServiceRules";
import { getT } from "@/i18n/server";
import { AddressForm } from "../../../account/addresses/AddressForm";
import { changeMyOrderAddress } from "../selfActions";
import { DeliverHereButton } from "./DeliverHereButton";
import { ContactLine } from "../ContactLine";

export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("order.self.addressTitle"), robots: { index: false } };
}

export default async function ChangeAddressPage({ params }: { params: Promise<{ number: string }> }) {
  const { number } = await params;
  const user = await currentUser();
  if (!user) redirect(`/login?next=/order/${encodeURIComponent(number)}/address`);
  const order = await db.order.findFirst({ where: { number, userId: user.id } });
  if (!order) notFound();
  const [t, settings] = await Promise.all([getT(), getSettings()]);
  const block = addressChangeBlock(order, settings.customerAddressChangeOn === 1);
  const back = <Link href={`/order/${order.number}`} className="text-sm text-ink-soft hover:underline">← {t("order.self.backTo", { number: order.number })}</Link>;

  if (block) {
    return (
      <div className="wrap grid max-w-2xl gap-4 py-10">
        {back}
        <div className="card grid gap-3 p-6">
          <h1 className="text-2xl font-bold">{t("order.self.addressTitle")}</h1>
          <p>{t.dyn(`order.self.err.${block}`, undefined, t("order.self.err.CLOSED"))}</p>
          {block !== "CLOSED" && <ContactLine />}
        </div>
      </div>
    );
  }

  const addresses = await db.address.findMany({ where: { userId: user.id }, orderBy: [{ isDefault: "desc" }, { name: "asc" }] });
  const isCurrent = (a: (typeof addresses)[number]) =>
    a.name === order.shipName && a.phone === order.shipPhone && a.line1 === order.shipLine1 && (a.line2 ?? "") === (order.shipLine2 ?? "") &&
    a.city === order.shipCity && a.state === order.shipState && a.pincode === order.shipPincode;

  return (
    <div className="wrap grid max-w-3xl gap-6 py-10">
      <div>
        {back}
        <h1 className="mt-1 text-3xl font-bold">{t("order.self.addressTitle")}</h1>
        <p className="mt-1 text-ink-soft">{t("order.self.addressIntro", { state: order.shipState })}</p>
      </div>

      <section className="card grid gap-1 p-5 text-sm">
        <h2 className="mb-1 font-bold">{t("order.self.current")}</h2>
        <p className="break-words">{order.shipName} · {order.shipPhone}</p>
        <p className="break-words text-ink-soft">{order.shipLine1}{order.shipLine2 ? `, ${order.shipLine2}` : ""}, {order.shipCity}, {order.shipState} {order.shipPincode}</p>
      </section>

      {addresses.length > 0 && (
        <section className="grid gap-3" aria-labelledby="saved-h">
          <h2 id="saved-h" className="text-xl font-bold">{t("order.self.savedTitle")}</h2>
          <ul className="grid gap-3">
            {addresses.map((a) => {
              const ok = sameState(a.state, order.shipState);
              const current = isCurrent(a);
              return (
                <li key={a.id} className={`card flex flex-wrap items-center justify-between gap-3 p-4 text-sm ${ok ? "" : "opacity-70"}`}>
                  <div className="min-w-0">
                    <p className="break-words font-semibold">{a.name} · {a.phone}</p>
                    <p className="break-words text-ink-soft">{a.line1}{a.line2 ? `, ${a.line2}` : ""}, {a.city}, {a.state} {a.pincode}</p>
                    {!ok && <p className="mt-1 text-xs text-ink-soft">{t("order.self.otherState")}</p>}
                  </div>
                  {current ? <span className="pill bg-leaf-100 text-leaf-800">{t("order.self.current")}</span> : ok && <DeliverHereButton number={order.number} addressId={a.id} />}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <section className="card grid gap-4 p-5 sm:p-6" aria-labelledby="new-h">
        <h2 id="new-h" className="text-lg font-bold">{addresses.length ? t("order.self.newTitle") : t("order.self.addressTitle")}</h2>
        <AddressForm
          action={changeMyOrderAddress}
          states={[order.shipState]}
          showDefault={false}
          submitLabel={t("order.self.useAddress")}
          address={{ name: order.shipName, phone: order.shipPhone, line1: "", line2: "", city: "", state: order.shipState, pincode: "" }}
        >
          <input type="hidden" name="number" value={order.number} />
        </AddressForm>
      </section>
    </div>
  );
}
