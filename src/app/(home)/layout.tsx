import { ChatWidget } from "@/components/chat/ChatWidget";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { CartDrawer } from "@/components/CartDrawer";
import { StoreAnalytics } from "@/components/analytics/StoreAnalytics";
import { WelcomePopup } from "@/components/promo/WelcomePopup";
import { RegisterSW } from "@/components/pwa/RegisterSW";
import { CompareTray } from "@/components/compare/CompareTray";
import { LanguageSuggest } from "@/components/i18n/LanguageSuggest";
import { AnnouncementBar } from "@/components/AnnouncementBar";
import { I18nProvider } from "@/i18n/client";
import { getLocale } from "@/i18n/server";
import { messagesFor } from "@/i18n/dictionaries";

// Home page: the same solid header as every other storefront page (the old see-through header over the
// storybook painting is components/home/HomeHeader.tsx, no longer used).
export default async function HomeLayout({ children }: { children: React.ReactNode }) {
  const locale = await getLocale();
  return (
    <I18nProvider locale={locale} messages={messagesFor(locale)}>
      <div id="top" className="theme-organic min-h-screen">
        <LanguageSuggest />
        <AnnouncementBar />
        <SiteHeader />
        <main>{children}</main>
        <SiteFooter />
        <CartDrawer />
        <CompareTray />
        <StoreAnalytics />
        <WelcomePopup />
        <RegisterSW />
        <ChatWidget />
      </div>
    </I18nProvider>
  );
}
