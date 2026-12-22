import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getT } from "@/i18n/server";
import { currentUser } from "@/lib/auth/auth";
import { safeNext } from "@/lib/auth/otpRules";
import { LoginClient } from "./LoginClient";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("auth.metaTitle"), robots: { index: false } };
}

export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const next = safeNext((await searchParams).next);
  // Already signed in as a customer: straight on to where they were going.
  const u = await currentUser();
  if (u && u.role === "CUSTOMER") redirect(next);
  const t = await getT();
  return (
    <div className="wrap grid place-items-center py-16">
      <div className="card grid w-full max-w-sm gap-5 p-6 sm:p-8">
        <div className="grid gap-1">
          <h1 className="text-2xl font-semibold">{t("auth.title")}</h1>
          <p className="text-sm text-ink-soft">{t("auth.intro")}</p>
        </div>
        <Suspense><LoginClient /></Suspense>
        <ul className="grid gap-1.5 border-t border-line pt-4 text-xs text-ink-soft">
          <li className="flex gap-2"><span aria-hidden className="text-leaf-700">✓</span>{t("auth.perk1")}</li>
          <li className="flex gap-2"><span aria-hidden className="text-leaf-700">✓</span>{t("auth.perk2")}</li>
          <li className="flex gap-2"><span aria-hidden className="text-leaf-700">✓</span>{t("auth.perk3")}</li>
        </ul>
      </div>
      <p className="mt-4 text-xs text-ink-faint">{t("auth.help")} <a href="/track" className="underline hover:text-leaf-700">{t("auth.trackLink")}</a></p>
    </div>
  );
}
