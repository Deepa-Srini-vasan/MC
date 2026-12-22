import Link from "next/link";
import type { Metadata } from "next";
import { INDIAN_STATES } from "@/lib/shipping/shipping";
import { currentBusiness } from "@/lib/b2b/b2b";
import { LeadForm } from "./LeadForm";
import { getT } from "@/i18n/server";

export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("b2b.meta.landingTitle"), description: t("b2b.meta.landingDesc") };
}

const BUYERS = ["distributors", "retailers", "corporate", "institutions"] as const;
const STEPS = ["register", "approved", "order", "pay"] as const;

export default async function BusinessPage() {
  const [b, t] = await Promise.all([currentBusiness(), getT()]);
  return (
    <>
      <section className="bg-leaf-800 text-white">
        <div className="wrap grid gap-5 py-14 md:grid-cols-[1.2fr_.8fr] md:items-center">
          <div className="grid gap-4">
            <span className="text-xs font-bold uppercase tracking-[.16em] text-grain-300">{t("b2b.landing.eyebrow")}</span>
            <h1 className="text-4xl font-bold leading-tight sm:text-5xl">{t("b2b.landing.title")}</h1>
            <p className="max-w-xl text-lg text-leaf-100">{t("b2b.landing.intro")}</p>
            <div className="flex flex-wrap gap-3">
              {b?.status === "APPROVED" ? (
                <Link href="/b2b" className="btn-accent px-6 py-3 text-base">{t("b2b.landing.goPortal")}</Link>
              ) : b ? (
                <Link href="/business/register" className="btn-accent px-6 py-3 text-base">{t("b2b.landing.checkStatus")}</Link>
              ) : (
                <Link href="/business/register" className="btn-accent px-6 py-3 text-base">{t("b2b.landing.register")}</Link>
              )}
              <a href="#enquiry" className="btn border border-leaf-500 px-6 py-3 text-base text-white hover:bg-leaf-700">{t("b2b.landing.talkSales")}</a>
            </div>
          </div>
          <ol className="grid gap-3 rounded-xl bg-leaf-900/60 p-5">
            {STEPS.map((s, i) => (
              <li key={s} className="grid grid-cols-[28px_1fr] gap-3">
                <span className="grid h-7 w-7 place-items-center rounded-full bg-grain-500 text-sm font-bold text-ink">{i + 1}</span>
                <span className="min-w-0"><b className="block">{t(`b2b.landing.steps.${s}.t`)}</b><span className="text-sm text-leaf-100">{t(`b2b.landing.steps.${s}.d`)}</span></span>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="wrap grid gap-6 py-14">
        <h2 className="text-2xl font-bold sm:text-3xl">{t("b2b.landing.whoTitle")}</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {BUYERS.map((k) => (
            <div key={k} className="card grid content-start gap-2 p-5">
              <h3 className="text-lg font-bold">{t(`b2b.landing.buyers.${k}.t`)}</h3>
              <p className="text-sm text-ink-soft">{t(`b2b.landing.buyers.${k}.d`)}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="enquiry" className="bg-leaf-50">
        <div className="wrap grid gap-8 py-14 md:grid-cols-[.8fr_1.2fr]">
          <div className="grid content-start gap-3">
            <h2 className="text-2xl font-bold sm:text-3xl">{t("b2b.landing.enquiryTitle")}</h2>
            <p className="text-ink-soft">{t("b2b.landing.enquiryText")}</p>
          </div>
          <LeadForm states={INDIAN_STATES} />
        </div>
      </section>
    </>
  );
}
