/**
 * Illustrated icons for the main categories and a few shop links (public/brand/icons/*.webp).
 * The pictures carry no text, so the labels next to them stay translated. A category added later
 * in Admin has no icon until one is added here; callers fall back to their previous look.
 */
const ICONS: Record<string, string> = {
  "noodles-pasta": "/brand/icons/noodles-pasta.webp",
  breakfast: "/brand/icons/breakfast.webp",
  muesli: "/brand/icons/muesli.webp",
  snacks: "/brand/icons/snacks.webp",
  "kids-health-mix": "/brand/icons/kids-health-mix.webp",
  "health-mix-porridge": "/brand/icons/health-mix-porridge.webp",
  all: "/brand/icons/all.webp",
  combos: "/brand/icons/combos.webp",
  offers: "/brand/icons/offers.webp",
  recipes: "/brand/icons/recipes.webp",
  game: "/brand/icons/game.webp",
  story: "/brand/icons/story.webp",
};

/** 3D icons used in the header (search, account, wishlist, cart, track order). */
export const UI_ICONS = {
  search: "/brand/icons/ui-search.webp",
  account: "/brand/icons/ui-account.webp",
  heart: "/brand/icons/ui-heart.webp",
  cart: "/brand/icons/ui-cart.webp",
  box: "/brand/icons/ui-box.webp",
  home: "/brand/icons/ui-home.webp",
  /** Language switcher (client artwork: millet globe with a speech bubble). */
  language: "/brand/icons/ui-language.webp",
} as const;

export function categoryIcon(slug: string): string | null {
  return ICONS[slug] ?? null;
}

/** Badge icons for product tags (Diet & benefits). Tags not listed here show without an icon. */
export const TAG_ICONS: Record<string, string> = {
  vegan: "/brand/icons/badge-leaf.webp",
  "no-maida": "/brand/icons/badge-flask.webp",
  "no-palm-oil": "/brand/icons/badge-flask.webp",
  "no-added-sugar": "/brand/icons/badge-flask.webp",
  "high-fibre": "/brand/icons/badge-millet.webp",
  kids: "/brand/icons/badge-heart.webp",
};
