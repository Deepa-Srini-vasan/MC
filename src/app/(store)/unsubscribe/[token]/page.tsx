import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { db } from "@/lib/core/db";
import { getT } from "@/i18n/server";
import { setMarketingConsent } from "@/lib/core/privacy";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("account.meta.unsubscribe"), robots: { index: false } };
}

async function stop(fd: FormData) {
  "use server";
  const token = String(fd.get("token"));
  const snap = await db.cartSnapshot.findUnique({ where: { token } });
  if (snap) await setMarketingConsent(snap.userId, false, "UNSUBSCRIBE_LINK");
  redirect(`/unsubscribe/${token}?done=1`);
}

// A button is used instead of stopping on page load, so link previews in chat apps can't unsubscribe people.
export default async function Unsubscribe({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ done?: string }> }) {
  const { token } = await params;
  const { done } = await searchParams;
  const t = await getT();
  return (
    <div className="wrap grid place-items-center py-20">
      <div className="card grid max-w-md gap-4 p-6">
        {done ? (
          <>
            <h1 className="text-2xl font-bold">{t("account.unsubscribe.doneTitle")}</h1>
            <p className="text-ink-soft">{t("account.unsubscribe.doneText")}</p>
          </>
        ) : (
          <>
            <h1 className="text-2xl font-bold">{t("account.unsubscribe.title")}</h1>
            <p className="text-ink-soft">{t("account.unsubscribe.text")}</p>
            <form action={stop}><input type="hidden" name="token" value={token} /><button className="btn-primary">{t("account.unsubscribe.button")}</button></form>
          </>
        )}
      </div>
    </div>
  );
}
