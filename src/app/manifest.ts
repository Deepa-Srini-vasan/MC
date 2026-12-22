import type { MetadataRoute } from "next";

/** Installable app ("Add to home screen"). Icons: node scripts/art/make-app-icons.mjs → public/icons. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Nutri Foodzee",
    short_name: "Nutri Foodzee",
    description: "Millet noodles, pasta, muesli, health mixes and snacks. No maida, no palm oil.",
    id: "/",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#F6F4EA",
    theme_color: "#245F27",
    lang: "en-IN",
    categories: ["food", "shopping", "health"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Shop all", url: "/c/all" },
      { name: "Recipes", url: "/recipes" },
      { name: "Track order", url: "/track" },
    ],
  };
}
