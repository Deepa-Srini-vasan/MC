import Link from "next/link";
import type { Metadata } from "next";
import { currentUser } from "@/lib/auth/auth";
import { db } from "@/lib/core/db";
import { BUSINESS_STATUS_LABEL, TIERS } from "@/lib/b2b/b2b";
import { RegisterClient } from "./RegisterClient";
import { getT } from "@/i18n/server";

export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("b2b.meta.register"), robots: { index: false } };
}

export default async function RegisterBusiness() {
  const user = await currentUser();
  const t = await getT();
  const tierLabel = (k: string) => t.dyn(`b2b.register.tiers.${k}`, undefined, TIERS[k as keyof typeof TIERS]?.label ?? k);
  const business = user ? await db.businessAccount.findUnique({ where: { userId: user.id } }) : null;

  if (business && business.status !== "REJECTED") {
    return (
      <div className="wrap grid max-w-xl gap-5 py-14">
        <h1 className="text-3xl font-bold">{business.businessName}</h1>
        <div className="card grid gap-2 p-6">
          <span className="text-xs font-semibold uppercase tracking-wide text-ink-soft">{t("b2b.register.appStatus")}</span>
          <span className="text-xl font-bold">{t.dyn(`b2b.register.status.${business.status}`, undefined, BUSINESS_STATUS_LABEL[business.status] ?? business.status)}</span>
          {business.status === "PENDING" && <p className="text-ink-soft">{t("b2b.register.pending")}</p>}
          {business.status === "APPROVED" && <Link href="/b2b" className="btn-primary justify-self-start">{t("b2b.landing.goPortal")}</Link>}
          {business.status === "SUSPENDED" && <p className="text-ink-soft">{business.statusNote ?? t("b2b.register.contactSales")}</p>}
          <p className="text-sm text-ink-faint">GSTIN <span className="font-mono">{business.gstin}</span> · {tierLabel(business.tier)}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="wrap grid max-w-2xl gap-6 py-12">
      <div className="grid gap-2">
        <h1 className="text-3xl font-bold">{t("b2b.meta.register")}</h1>
        <p className="text-ink-soft">{t("b2b.register.intro")}</p>
      </div>
      {business?.status === "REJECTED" && (
        <p className="rounded-lg bg-grain-50 px-4 py-3 text-sm text-grain-700">{business.statusNote ? t("b2b.register.rejectedNote", { note: business.statusNote }) : t("b2b.register.rejected")}</p>
      )}
      <RegisterClient
        loggedIn={!!user}
        tiers={Object.keys(TIERS).map((k) => ({ value: k, label: tierLabel(k) }))}
        defaults={{ contactName: user?.name ?? "", email: user?.email ?? "" }}
      />
    </div>
  );
}
