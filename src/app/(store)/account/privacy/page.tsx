import Link from "next/link";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { db } from "@/lib/db";
import { currentUser, readSession } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { rupees } from "@/lib/money";
import { getGrievanceOfficer, hasGrievanceOfficer } from "@/lib/storeContent";
import { checkDeletion, pendingDeletion } from "@/lib/privacy";
import { EXPORTS_PER_DAY, isSessionFresh } from "@/lib/privacyRules";
import { getT, getLocale } from "@/i18n/server";
import { formatDate } from "@/i18n/format";
import { keepAccount, setMarketing } from "./actions";
import { AnalyticsChoice, BlockList, CorrectionForm, DeleteForm, ReauthBox } from "./PrivacyForms";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("privacy.meta.title"), robots: { index: false } };
}

const MESSAGES: Record<string, "export.again" | "export.limit"> = { again: "export.again", limit: "export.limit" };

export default async function PrivacyPage({ searchParams }: { searchParams: Promise<{ export?: string }> }) {
  const user = await currentUser();
  if (!user || user.role !== "CUSTOMER") redirect("/login?next=/account/privacy");
  const [t, locale, s, settings, officer, sp] = await Promise.all([getT(), getLocale(), readSession(), getSettings(), getGrievanceOfficer(), searchParams]);
  const fresh = !!s && isSessionFresh(s.iat, new Date());
  const [pending, check, consent, requests] = await Promise.all([
    pendingDeletion(user.id),
    checkDeletion(user.id),
    db.consentEvent.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 10 }),
    db.dataRequest.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 20 }),
  ]);
  const walletPaise = check.facts.walletPaise;
  // A wallet balance alone doesn't hide the form: the customer may choose to give it up.
  const hardBlocks = check.blocks.filter((b) => b.code !== "WALLET");
  const giftCardPaise = check.giftCards.reduce((sum, g) => sum + g.amountPaise, 0);
  const exportMsg = sp.export && MESSAGES[sp.export];
  const days = settings.deletionGraceDays;

  return (
    <div className="wrap grid max-w-3xl gap-6 py-10">
      <div>
        <Link href="/account" className="text-sm font-semibold text-ink-soft hover:underline">← {t("account.backToAccount")}</Link>
        <h1 className="text-3xl font-bold">{t("privacy.meta.title")}</h1>
        <p className="mt-1 text-ink-soft">{t("privacy.intro")}</p>
      </div>

      {pending && (
        <section className="card grid gap-3 border-l-4 border-l-red-600 bg-red-50 p-5" role="alert">
          <h2 className="text-lg font-bold text-red-900">{t("privacy.pendingTitle", { date: formatDate(pending.scheduledFor ?? new Date(), locale) })}</h2>
          <p className="text-sm text-red-900">{t("privacy.pendingText")}</p>
          <form action={keepAccount}><button className="btn-primary">{t("privacy.keepAccount")}</button></form>
        </section>
      )}

      {!fresh && (
        <section className="card grid gap-2 p-5 sm:p-6" aria-labelledby="pr-reauth-h" id="confirm">
          <h2 id="pr-reauth-h" className="text-lg font-bold">{t("privacy.reauth.title")}</h2>
          <ReauthBox phone={user.phone} />
        </section>
      )}

      <section className="card grid gap-3 p-5 sm:p-6" aria-labelledby="pr-export-h" id="export">
        <h2 id="pr-export-h" className="text-lg font-bold">{t("privacy.export.title")}</h2>
        <p className="text-sm text-ink-soft">{t("privacy.export.text")}</p>
        <p className="text-xs text-ink-soft">{t("privacy.export.notIncluded")}</p>
        {exportMsg && <p className="rounded-2xl bg-grain-50 px-4 py-3 text-sm ring-1 ring-grain-300" role="status">{t(`privacy.${exportMsg}`, { count: EXPORTS_PER_DAY })}</p>}
        {fresh
          ? <form action="/api/account/privacy/export" method="post"><button className="btn-primary">{t("privacy.export.button")}</button></form>
          : <p className="text-sm font-semibold"><a href="#confirm" className="text-leaf-700 underline">{t("privacy.reauth.title")}</a></p>}
      </section>

      <section className="card grid gap-3 p-5 sm:p-6" aria-labelledby="pr-correct-h">
        <h2 id="pr-correct-h" className="text-lg font-bold">{t("privacy.correct.title")}</h2>
        <p className="text-sm text-ink-soft">{t("privacy.correct.text")}</p>
        <ul className="grid gap-1 text-sm">
          <li><Link href="/account/profile" className="font-semibold text-leaf-700 underline">{t("privacy.correct.profile")}</Link></li>
          <li><Link href="/account/addresses" className="font-semibold text-leaf-700 underline">{t("privacy.correct.addresses")}</Link></li>
        </ul>
        <h3 className="mt-2 font-bold">{t("privacy.correct.elseTitle")}</h3>
        <p className="text-sm text-ink-soft">{t("privacy.correct.elseText")}</p>
        <CorrectionForm />
      </section>

      <section className="card grid gap-4 p-5 sm:p-6" aria-labelledby="pr-consent-h">
        <h2 id="pr-consent-h" className="text-lg font-bold">{t("privacy.consent.title")}</h2>
        <div className="grid gap-2">
          <h3 className="font-bold">{t("privacy.consent.marketing")}</h3>
          <p className="text-sm">{user.marketingOptOut ? t("privacy.consent.marketingOff") : t("privacy.consent.marketingOn")}</p>
          <form action={setMarketing}>
            <input type="hidden" name="on" value={user.marketingOptOut ? "1" : "0"} />
            <button className="btn-ghost px-4 py-1.5 text-sm">{user.marketingOptOut ? t("privacy.consent.give") : t("privacy.consent.withdraw")}</button>
          </form>
          <p className="text-xs text-ink-soft">{t("privacy.consent.orderNote")}</p>
          {consent.length > 0 && (
            <details className="text-sm">
              <summary className="cursor-pointer font-semibold">{t("privacy.consent.history")}</summary>
              <ul className="mt-2 grid gap-1 text-ink-soft">
                {consent.map((c) => (
                  <li key={c.id}>{formatDate(c.createdAt, locale)}: {c.granted ? t("privacy.consent.granted") : t("privacy.consent.withdrawn")} ({t.dyn(`privacy.consent.sources.${c.source}`, undefined, c.source)})</li>
                ))}
              </ul>
            </details>
          )}
        </div>
        <div className="grid gap-2 border-t border-line pt-4">
          <h3 className="font-bold">{t("privacy.consent.analytics")}</h3>
          <AnalyticsChoice />
        </div>
      </section>

      {!pending && (
        <section className="card grid gap-4 p-5 sm:p-6" aria-labelledby="pr-delete-h" id="delete">
          <h2 id="pr-delete-h" className="text-lg font-bold">{t("privacy.delete.title")}</h2>
          <p className="text-sm">{t("privacy.delete.text", { days })}</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <h3 className="text-sm font-bold">{t("privacy.delete.removedTitle")}</h3>
              <ul className="mt-1 grid list-disc gap-1 pl-5 text-sm text-ink-soft">
                <li>{t("privacy.delete.removed1")}</li>
                <li>{t("privacy.delete.removed2")}</li>
                <li>{t("privacy.delete.removed3")}</li>
                <li>{t("privacy.delete.removed4")}</li>
                <li>{t("privacy.delete.removed5", { points: check.pointsBalance })}</li>
              </ul>
            </div>
            <div>
              <h3 className="text-sm font-bold">{t("privacy.delete.keptTitle")}</h3>
              <ul className="mt-1 grid list-disc gap-1 pl-5 text-sm text-ink-soft">
                <li>{t("privacy.delete.kept1")}</li>
                <li>{t("privacy.delete.kept2")}</li>
                <li>{t("privacy.delete.kept3")}</li>
              </ul>
            </div>
          </div>
          <p className="text-sm text-ink-soft">{t("privacy.delete.phoneFree")}</p>
          {giftCardPaise > 0 && <p className="rounded-2xl bg-grain-50 px-4 py-3 text-sm ring-1 ring-grain-300">{t("privacy.delete.giftCards", { amount: rupees(giftCardPaise) })}</p>}
          {hardBlocks.length > 0 ? (
            <div className="grid gap-2">
              <h3 className="font-bold">{t("privacy.delete.blockedTitle")}</h3>
              <BlockList blocks={check.blocks} />
            </div>
          ) : fresh ? (
            <>
              {walletPaise > 0 && <BlockList blocks={check.blocks} />}
              <DeleteForm walletPaise={walletPaise} days={days} />
            </>
          ) : (
            <p className="text-sm font-semibold"><a href="#confirm" className="text-leaf-700 underline">{t("privacy.delete.errors.fresh")}</a></p>
          )}
        </section>
      )}

      <section className="card grid gap-3 p-5 sm:p-6" aria-labelledby="pr-req-h">
        <h2 id="pr-req-h" className="text-lg font-bold">{t("privacy.requests.title")}</h2>
        {requests.length === 0 && <p className="text-sm text-ink-soft">{t("privacy.requests.none")}</p>}
        <ul className="grid gap-2 text-sm">
          {requests.map((r) => (
            <li key={r.id} className="rounded-2xl border border-line p-3">
              <p className="flex flex-wrap items-center gap-2">
                <b className="tnum">{r.number}</b>
                <span>{t.dyn(`privacy.requests.types.${r.type}`, undefined, r.type)}</span>
                <span className="pill bg-leaf-100 text-leaf-800">{t.dyn(`privacy.requests.statuses.${r.status}`, undefined, r.status)}</span>
                <span className="text-xs text-ink-soft">{formatDate(r.createdAt, locale)}</span>
              </p>
              {(r.status === "OPEN") && <p className="text-xs text-ink-soft">{t("privacy.requests.due", { date: formatDate(r.dueAt, locale) })}</p>}
              {r.resolution && r.type !== "EXPORT" && <p className="text-ink-soft">{t("privacy.requests.answer", { text: r.resolution })}</p>}
            </li>
          ))}
        </ul>
      </section>

      <section className="card grid gap-2 p-5 sm:p-6" aria-labelledby="pr-officer-h">
        <h2 id="pr-officer-h" className="text-lg font-bold">{t("privacy.officer.title")}</h2>
        {hasGrievanceOfficer(officer) ? (
          <>
            <p className="text-sm text-ink-soft">{t("privacy.officer.text")}</p>
            <p className="text-sm" lang="en-IN">
              <b>{officer.name}</b>{officer.designation && <>, {officer.designation}</>}<br />
              {officer.email && <><a href={`mailto:${officer.email}`} className="text-leaf-700 underline">{officer.email}</a><br /></>}
              {officer.phone && <>{officer.phone}<br /></>}
              {officer.address}
            </p>
          </>
        ) : <p className="text-sm text-ink-soft">{t("privacy.officer.notSet")}</p>}
        <Link href="/privacy-request" className="text-sm font-semibold text-leaf-700 underline">{t("privacy.officer.form")}</Link>
      </section>
    </div>
  );
}
