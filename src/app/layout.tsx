import type { Metadata, Viewport } from "next";
import { presentArt } from "@/lib/content/siteArt";
import { Outfit, Inter, Fraunces, Nunito, Playfair_Display, Lora, Nunito_Sans, Noto_Sans_Tamil, Noto_Sans_Devanagari, Noto_Sans_Telugu, Noto_Sans_Malayalam, Noto_Sans_Kannada } from "next/font/google";
import { headers } from "next/headers";
import "./globals.css";
import { CartProvider } from "@/components/cart";
import { HTML_LANG, isLocale, LOCALE_HEADER } from "@/i18n/config";
import { getT } from "@/i18n/server";

const display = Outfit({ subsets: ["latin"], variable: "--font-display", weight: ["500", "600", "700"] });
// Named --font-inter (globals.css maps --font-body to it) so themes can add script fallbacks after it.
const body = Inter({ subsets: ["latin"], variable: "--font-inter" });
// Storefront storybook fonts: a soft fairy-tale serif for headings, a friendly sans for text.
const kidDisplay = Fraunces({ subsets: ["latin"], variable: "--font-kid-display", axes: ["SOFT", "WONK", "opsz"] });
const kidBody = Nunito({ subsets: ["latin"], variable: "--font-kid-body", weight: ["400", "600", "700", "800"] });
// Storefront "classic" theme: a traditional serif for headings (body text is Inter).
const serif = Playfair_Display({ subsets: ["latin"], variable: "--font-serif", weight: ["500", "600", "700"] });
// Storefront "organic" theme (design/system/MASTER.md): Lora headings, Nunito Sans text.
const organicDisplay = Lora({ subsets: ["latin"], variable: "--font-lora", weight: ["500", "600", "700"] });
const organicBody = Nunito_Sans({ subsets: ["latin"], variable: "--font-nunito-sans" });
// Indian-language pages: glyph fallbacks after the storybook fonts (Latin text keeps the storybook look).
// No metric-adjusted fallback face, so these never take over Latin letters; not preloaded on English pages.
const tamil = Noto_Sans_Tamil({ subsets: ["tamil"], variable: "--font-tamil", adjustFontFallback: false, preload: false, display: "swap" });
const deva = Noto_Sans_Devanagari({ subsets: ["devanagari"], variable: "--font-deva", adjustFontFallback: false, preload: false, display: "swap" });
const telugu = Noto_Sans_Telugu({ subsets: ["telugu"], variable: "--font-telugu", adjustFontFallback: false, preload: false, display: "swap" });
const malayalam = Noto_Sans_Malayalam({ subsets: ["malayalam"], variable: "--font-malayalam", adjustFontFallback: false, preload: false, display: "swap" });
const kannada = Noto_Sans_Kannada({ subsets: ["kannada"], variable: "--font-kannada", adjustFontFallback: false, preload: false, display: "swap" });

// Default title/description in the visitor's language (admin and invoices are always English).
export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return {
    metadataBase: new URL(process.env.SITE_URL || "http://localhost:3000"),
    title: { default: t("home.meta.title"), template: "%s | Nutri Foodzee" },
    description: t("home.meta.description"),
    // Installable app: manifest is src/app/manifest.ts; icons from scripts/art/make-app-icons.mjs.
    // Setting `icons` here switches off the automatic tag for src/app/icon.png, so the tab icons are named too.
    icons: {
      icon: [
        { url: "/favicon.ico", sizes: "16x16 32x32 48x48", type: "image/x-icon" },
        { url: "/icon.png", sizes: "64x64", type: "image/png" },
      ],
      apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180" }],
    },
    appleWebApp: { capable: true, title: "Nutri Foodzee", statusBarStyle: "default" },
  };
}

export const viewport: Viewport = { themeColor: "#245F27" };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Set by src/middleware.ts for every request (admin and invoices are always English).
  const h = (await headers()).get(LOCALE_HEADER);
  const locale = isLocale(h) ? h : "en";
  return (
    <html lang={HTML_LANG[locale]} data-locale={locale} data-art={presentArt()} className={`${display.variable} ${body.variable} ${kidDisplay.variable} ${kidBody.variable} ${serif.variable} ${organicDisplay.variable} ${organicBody.variable} ${tamil.variable} ${deva.variable} ${telugu.variable} ${malayalam.variable} ${kannada.variable}`}>
      <body>
        <CartProvider>{children}</CartProvider>
      </body>
    </html>
  );
}
