import Link from "next/link";
import type { Metadata } from "next";
import { getGrievanceOfficer, hasGrievanceOfficer } from "@/lib/content/storeContent";
import { getT } from "@/i18n/server";
import { RequestForm } from "./RequestForm";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("privacy.meta.requestTitle"), robots: { index: false } };
}

export default async function PrivacyRequestPage() {
  const [t, officer] = await Promise.all([getT(), getGrievanceOfficer()]);
  return (
    <div className="wrap grid max-w-2xl gap-5 py-10">
      <div>
        <h1 className="text-3xl font-bold">{t("privacy.publicForm.title")}</h1>
        <p className="mt-2 text-ink-soft">{t("privacy.publicForm.intro")} <Link href="/account/privacy" className="font-semibold text-leaf-700 underline">{t("privacy.publicForm.accountLink")}</Link>.</p>
      </div>
      <RequestForm />
      <section className="card grid gap-2 p-5" aria-labelledby="pq-officer-h">
        <h2 id="pq-officer-h" className="font-bold">{t("privacy.officer.title")}</h2>
        {hasGrievanceOfficer(officer) ? (
          <p className="text-sm" lang="en-IN">
            <b>{officer.name}</b>{officer.designation && <>, {officer.designation}</>}<br />
            {officer.email && <><a href={`mailto:${officer.email}`} className="text-leaf-700 underline">{officer.email}</a><br /></>}
            {officer.phone && <>{officer.phone}<br /></>}
            {officer.address}{officer.hours && <><br />{officer.hours}</>}
          </p>
        ) : <p className="text-sm text-ink-soft">{t("privacy.officer.notSet")}</p>}
      </section>
    </div>
  );
}
