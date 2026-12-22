import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { getLocale, getT } from "@/i18n/server";
import { localeAlternates } from "@/i18n/seo";
import Link from "next/link";
import { getGrievanceOfficer, getStoreContent, hasGrievanceOfficer } from "@/lib/content/storeContent";
import { COOKIE_LIST } from "@/lib/core/cookieList";
import { getSettings } from "@/lib/core/settings";

/**
 * "Your privacy rights" on the privacy policy. DRAFT, plain description of what the store's tools do;
 * TODO(lawyer): review against the DPDP Act 2023 and Rules before launch (see README → Privacy rights).
 */
const RIGHTS = (graceDays: number, responseDays: number) => [
  ["See and download your data", "Signed-in customers can download a copy of the personal data we hold about them from My account → Privacy & my data. For your safety we send a fresh one-time code to your mobile first."],
  ["Correct your data", "You can change your name, email, birthday, preferences and saved addresses yourself. For anything else, send a correction request from the same page or the privacy request form."],
  ["Delete your account", `You can ask us to delete your account from Privacy & my data. It is deleted ${graceDays} days later, so you can change your mind by logging in. We cannot delete an account while an order, return, refund, subscription or business account is still open, and we will not take away wallet money without your clear agreement. After deletion your profile, saved addresses, wishlist, saved cart, alerts and review photos are removed. Orders, GST invoices, credit notes and payment records are kept for the period required by tax law, without being used to contact you.`],
  ["Withdraw consent", "You can stop WhatsApp offers and reminders at any time (from your account, the privacy page or the link in any marketing message) and change your cookie choice with “Cookie settings”. Messages needed for your orders, such as order and delivery updates, continue."],
  ["Complain", `You can raise a complaint with our grievance officer (details below) using the privacy request form. We aim to reply within ${responseDays} days. If you are not satisfied with our answer, you may approach the authority set up under the law.`],
] as const;

// DRAFT policy text for development. Legal text stays English in every language (only the title is translated). Have these reviewed by your legal/compliance advisor before launch.
const POLICIES: Record<string, { title: string; body: string[] }> = {
  shipping: {
    title: "Shipping policy",
    body: [
      "We ship across India through our courier partners. Most orders are packed and dispatched from our unit in Tiruchengode the same working day.",
      "Delivery takes 2–3 days within Tamil Nadu and nearby cities and 4–7 days elsewhere. Remote areas may take longer.",
      "Shipping is free on orders above the free-shipping value shown on the site. Below that, a flat shipping fee applies and is shown at checkout.",
      "Orders are paid online at checkout (UPI, cards, net banking or wallets). Cash on delivery is not offered at present.",
    ],
  },
  returns: {
    title: "Returns & refunds",
    body: [
      "Because our products are food, we cannot accept returns of opened or used packs.",
      "If your order arrives damaged, has a wrong item, or is past its best-before date, tell us within 48 hours of delivery with a photo of the pack and the batch number. We'll send a replacement or a full refund.",
      "Our accounts team processes approved refunds within 3 working days. The money goes back to the original payment method; your bank may take a few more days to show it.",
      "You can cancel an order any time before it is packed, from your order page.",
    ],
  },
  privacy: {
    title: "Privacy policy",
    body: [
      "We collect your name, mobile number, email and delivery address to process and deliver your orders, and to send order updates by SMS, WhatsApp and email.",
      "We do not store card or UPI details. Payments are processed by our payment gateway.",
      "We share your delivery details only with our courier partners for delivery. We do not sell your data.",
      "Cookies: essential cookies keep your cart and sign-in working. Analytics cookies (Google Analytics and Meta Pixel) are used only if you choose “Accept analytics” on the cookie banner; they tell us which pages and products are popular and never include your name, phone number, email or address. You can change your choice any time from “Cookie settings” in the footer, and we remember it for 6 months.",
    ],
  },
  terms: {
    title: "Terms of service",
    body: [
      "All prices are in Indian Rupees and include GST. Prices and offers may change without notice; the price at the time of order applies.",
      "Products are sold subject to availability. If an item becomes unavailable after you order, we will refund it in full.",
      "Nutrition values shown are approximate. Please read the pack label for allergen and dietary information before consuming.",
      "These terms are governed by the laws of India. Disputes are subject to the courts of Namakkal, Tamil Nadu.",
    ],
  },
};

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const slug = (await params).slug;
  const p = POLICIES[slug];
  if (!p) return {};
  const t = await getT();
  return { title: t.dyn(`footer.policies.${slug}`, undefined, p.title), alternates: await localeAlternates(`/policies/${slug}`) };
}

export default async function PolicyPage({ params }: { params: Promise<{ slug: string }> }) {
  const slug = (await params).slug;
  const p = POLICIES[slug];
  if (!p) notFound();
  const [t, locale, officer, settings, store] = await Promise.all([getT(), getLocale(), getGrievanceOfficer(), getSettings(), getStoreContent()]);
  return (
    <article className="wrap grid max-w-2xl gap-4 py-12">
      <h1 className="text-3xl font-bold">{t.dyn(`footer.policies.${slug}`, undefined, p.title)}</h1>
      {locale !== "en" && <p className="rounded-2xl bg-grain-50 px-4 py-3 text-sm font-semibold text-ink-soft ring-1 ring-grain-300">{t("footer.policies.englishOnly")}</p>}
      <div lang="en-IN" className="grid gap-4">
        {p.body.map((text) => <p key={text} className="text-ink-soft">{text}</p>)}
        {slug === "privacy" && (
          <>
            <h2 id="rights" className="mt-4 text-xl font-bold">Your privacy rights</h2>
            <ul className="grid gap-3">
              {RIGHTS(settings.deletionGraceDays, settings.privacyResponseDays).map(([h, text]) => (
                <li key={h} className="text-ink-soft"><b className="text-ink">{h}.</b> {text}</li>
              ))}
            </ul>
            <p className="text-ink-soft">
              Signed in? Go to <Link href="/account/privacy" className="font-semibold text-leaf-700 underline">Privacy &amp; my data</Link>. No account, or a complaint? Use the <Link href="/privacy-request" className="font-semibold text-leaf-700 underline">privacy request form</Link>.
            </p>

            <h2 id="grievance" className="mt-4 text-xl font-bold">Grievance officer</h2>
            {hasGrievanceOfficer(officer) ? (
              <p className="text-ink-soft">
                <b className="text-ink">{officer.name}</b>{officer.designation && <>, {officer.designation}</>}, MM Nutri Foodzee Pvt Ltd<br />
                {officer.email && <>Email: <a href={`mailto:${officer.email}`} className="text-leaf-700 underline">{officer.email}</a><br /></>}
                {officer.phone && <>Phone: {officer.phone}<br /></>}
                {officer.address && <>Address: {officer.address}<br /></>}
                {officer.hours && <>Hours: {officer.hours}</>}
              </p>
            ) : (
              // Until a named officer is saved: a working route for complaints, never a placeholder.
              <p className="text-ink-soft">
                For a complaint about your personal data or an order, use the <Link href="/privacy-request" className="font-semibold text-leaf-700 underline">privacy request and complaints form</Link>
                {store.email && <>, or email <a href={`mailto:${store.email}`} className="text-leaf-700 underline">{store.email}</a></>}
                {store.phone && <>, or call {store.phone}</>}. We acknowledge complaints within 48 hours and answer within {settings.privacyResponseDays} days.
              </p>
            )}

            <h2 id="cookies" className="mt-4 text-xl font-bold">Cookies and browser storage we use</h2>
            <p className="text-ink-soft">Analytics items are set only after you choose “Accept analytics”. Browser storage stays on your device and is not sent to us, except your cart and wishlist when you sign in.</p>
            <div className="overflow-x-auto rounded-2xl ring-1 ring-line">
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead className="bg-leaf-50 text-xs uppercase text-ink-soft">
                  <tr><th className="px-3 py-2">Name</th><th className="px-3 py-2">Type</th><th className="px-3 py-2">Purpose</th><th className="px-3 py-2">Kept for</th><th className="px-3 py-2">Set by</th></tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {COOKIE_LIST.map((c) => (
                    <tr key={c.name} className="align-top">
                      <td className="px-3 py-2 font-mono text-xs">{c.name}</td>
                      <td className="px-3 py-2">{c.kind}<span className="block text-xs text-ink-soft">{c.storage}</span></td>
                      <td className="px-3 py-2 text-ink-soft">{c.purpose}</td>
                      <td className="px-3 py-2">{c.duration}</td>
                      <td className="px-3 py-2">{c.setBy}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </article>
  );
}
