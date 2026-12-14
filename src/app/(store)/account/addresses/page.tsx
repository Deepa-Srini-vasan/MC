import Link from "next/link";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { db } from "@/lib/db";
import { currentUser } from "@/lib/auth";
import { INDIAN_STATES } from "@/lib/shipping";
import { AddressCard } from "./AddressCard";
import { AddressForm } from "./AddressForm";
import { getT } from "@/i18n/server";

export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("account.meta.addresses"), robots: { index: false } };
}

export default async function AddressesPage() {
  const user = await currentUser();
  if (!user) redirect("/login?next=/account/addresses");
  const t = await getT();
  const addresses = await db.address.findMany({ where: { userId: user.id }, orderBy: [{ isDefault: "desc" }, { name: "asc" }] });
  return (
    <div className="wrap grid max-w-3xl gap-6 py-10">
      <div>
        <Link href="/account" className="text-sm font-semibold text-ink-soft hover:underline">← {t("account.backToAccount")}</Link>
        <h1 className="text-3xl font-bold">{t("account.meta.addresses")}</h1>
        <p className="text-ink-soft">{t("account.addresses.intro")}</p>
      </div>
      {addresses.length > 0 ? (
        <ul className="grid gap-4">
          {addresses.map((a) => <AddressCard key={a.id} address={{ ...a, line2: a.line2 ?? "" }} states={INDIAN_STATES} />)}
        </ul>
      ) : (
        <p className="card p-6 text-ink-soft">{t("account.addresses.none")}</p>
      )}
      {addresses.length < 10 && (
        <section className="card grid gap-4 p-5 sm:p-6">
          <h2 className="text-lg font-bold">{t("account.addresses.addNew")}</h2>
          <AddressForm states={INDIAN_STATES} submitLabel={t("account.addresses.add")} />
        </section>
      )}
    </div>
  );
}
