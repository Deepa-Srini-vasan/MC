import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { currentBusiness, TIERS } from "@/lib/b2b/b2b";
import { B2BNav } from "./B2BNav";
import { getT } from "@/i18n/server";

export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: { default: t("b2b.meta.portal"), template: t("b2b.meta.portalTemplate") }, robots: { index: false } };
}

export default async function B2BLayout({ children }: { children: React.ReactNode }) {
  const b = await currentBusiness();
  if (!b || b.status !== "APPROVED") redirect("/business/register");
  const t = await getT();
  return (
    <div className="wrap grid gap-6 py-8">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-line pb-4">
        <div className="min-w-0">
          <span className="text-xs font-semibold uppercase tracking-wide text-leaf-600">{t("b2b.nav.portal", { tier: t.dyn(`b2b.register.tiers.${b.tier}`, undefined, TIERS[b.tier as keyof typeof TIERS]?.label ?? b.tier) })}</span>
          <h1 className="text-2xl font-bold">{b.businessName}</h1>
        </div>
        <B2BNav />
      </div>
      {b.salesContactPhone && (
        <aside className="flex flex-wrap items-center gap-3 rounded-lg bg-leaf-50 px-4 py-3 text-sm" aria-label={t("b2b.contact.title")}>
          <span><span className="text-ink-soft">{t("b2b.contact.title")}:</span> <b>{b.salesContactName || t("b2b.contact.team")}</b></span>
          <a href={`https://wa.me/91${b.salesContactPhone}?text=${encodeURIComponent(t("b2b.contact.waText", { business: b.businessName }))}`} target="_blank" rel="noopener noreferrer" className="btn-primary px-3 py-1.5 text-sm">{t("b2b.contact.whatsapp")}</a>
          <a href={`tel:+91${b.salesContactPhone}`} className="btn-ghost px-3 py-1.5 text-sm">{t("b2b.contact.call", { phone: b.salesContactPhone })}</a>
        </aside>
      )}
      {children}
    </div>
  );
}
