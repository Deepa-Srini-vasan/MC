import { getStoreContent, telHref, waHref } from "@/lib/content/storeContent";
import { getT } from "@/i18n/server";

/** "Contact us: Call … · WhatsApp · email" for orders the customer can't change online. */
export async function ContactLine() {
  const [c, t] = await Promise.all([getStoreContent(), getT()]);
  if (!c.phone && !c.whatsapp && !c.email) return null;
  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
      <span className="text-ink-soft">{t("order.self.contactUs")}</span>
      {c.whatsapp && <a href={waHref(c.whatsapp)} target="_blank" rel="noopener noreferrer" className="font-semibold text-leaf-700 underline">{t("footer.contact.whatsapp")}<span className="sr-only">{t("header.newTab")}</span></a>}
      {c.phone && <a href={telHref(c.phone)} className="font-semibold text-leaf-700 underline">{t("footer.contact.call", { phone: c.phone })}</a>}
      {c.email && <a href={`mailto:${c.email}`} className="break-all font-semibold text-leaf-700 underline">{c.email}</a>}
    </p>
  );
}
