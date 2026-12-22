import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { db } from "@/lib/core/db";
import { getT } from "@/i18n/server";
import { subscriberByToken } from "@/lib/marketing/newsletter";

export const metadata: Metadata = { title: "Newsletter", robots: { index: false } };

async function act(fd: FormData) {
  "use server";
  const token = String(fd.get("token"));
  const stop = fd.get("stop") === "1";
  const sub = await subscriberByToken(token);
  if (sub) {
    await db.newsletterSubscriber.update({
      where: { id: sub.id },
      data: stop ? { unsubscribedAt: sub.unsubscribedAt ?? new Date() } : { confirmedAt: sub.confirmedAt ?? new Date(), unsubscribedAt: null },
    });
  }
  redirect(`/newsletter/${token}?done=${stop ? "stop" : "yes"}`);
}

// Buttons, not actions on page load, so link previews in mail and chat apps can't confirm or unsubscribe people.
export default async function NewsletterPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ stop?: string; done?: string }> }) {
  const { token } = await params;
  const { stop, done } = await searchParams;
  const [t, sub] = await Promise.all([getT(), subscriberByToken(token)]);
  const email = sub?.email ?? "";
  const body = !sub ? (
    <p className="text-ink-soft">{t("footer.newsletterPage.invalid")}</p>
  ) : done ? (
    <p className="text-lg font-semibold">{t(done === "stop" ? "footer.newsletterPage.stopped" : "footer.newsletterPage.confirmed")}</p>
  ) : (
    <>
      <h1 className="text-2xl font-bold">{t(stop ? "footer.newsletterPage.stopTitle" : "footer.newsletterPage.confirmTitle")}</h1>
      <p className="text-ink-soft">{t(stop ? "footer.newsletterPage.stopText" : "footer.newsletterPage.confirmText", { email })}</p>
      <form action={act}>
        <input type="hidden" name="token" value={token} />
        {stop && <input type="hidden" name="stop" value="1" />}
        <button className="btn-primary">{t(stop ? "footer.newsletterPage.stopButton" : "footer.newsletterPage.confirmButton")}</button>
      </form>
    </>
  );
  return <div className="wrap grid place-items-center py-20"><div className="card grid max-w-md gap-4 p-6">{body}</div></div>;
}
