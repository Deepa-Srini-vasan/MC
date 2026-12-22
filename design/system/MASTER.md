# Nutri Foodzee — Design System (Master)

Source of truth for the storefront look. Built with the **UI/UX Pro Max** skill
(github.com/nextlevelbuilder/ui-ux-pro-max-skill): style row `organic-biophilic`, typography pairing
"calm, wellness, organic" (Lora), UX rules from its priority table. Page-specific overrides go in
`pages/<page>.md`; without one, this file applies.

Implemented as the `.theme-organic` class in `src/app/globals.css` (tokens + shapes), applied by
`src/app/(home)/layout.tsx`, `src/app/(store)/layout.tsx` and `src/app/not-found.tsx`. The older
`.theme-classic` (navy/serif) and `.theme-kids` (storybook) themes are still in the CSS; switching a layout
back to one of them restores that look. Admin keeps `.theme-admin`.

## Style — Organic Biophilic
- Product type: organic / traditional food e-commerce for families (Tamil Nadu, English / Tamil / Hindi).
- Keywords: nature, organic shapes, green, rounded, flowing, wellness, earthy, natural textures.
- Do: earth tones dominant, organic curves, subtle natural texture, green accents, rounded everywhere, calm.
- Don't use for: tech, gaming, industrial looks. No glassmorphism, no neon, no emoji as icons.

## Colours (Tailwind token → value; all text pairs pass WCAG AA 4.5:1)
| Role | Token | Hex | Notes |
|---|---|---|---|
| Primary (buttons, links, prices) | `leaf-700` | `#245F27` | white text 7.7:1 |
| Primary hover / dark bands | `leaf-800` / `leaf-900` | `#1C4A20` / `#143618` | footer, announcement bar |
| Leaf tints | `leaf-50` `leaf-100` `leaf-200` | `#F0F6EC` `#DFEDD6` `#BCD9AE` | tile backgrounds, rings |
| Leaf mid | `leaf-500` `leaf-600` | `#3E8A3A` `#2F7430` | icons, focus ring |
| Accent (millet gold) | `grain-500` | `#C98A2E` | **dark text only** (white fails, 2.9:1) |
| Earth brown (kicker text) | `grain-700` | `#8B4513` | 6.4:1 on paper |
| Gold tints | `grain-50` `grain-100` `grain-300` | `#FBF5E8` `#F4E6C8` `#E5C07A` | |
| Text | `ink` | `#22301F` | 12.6:1 on paper |
| Secondary text | `ink-soft` | `#4F5E4A` | 6.3:1 |
| Hints, placeholders | `ink-faint` | `#667360` | 4.55:1 on paper |
| Lines | `line` | `#E3E6D6` | |
| Page background | `paper` | `#F6F4EA` | warm beige + faint grain texture |
| Sky accent | `sky-100` | `#E4F3FF` | occasional tile tint |
| Sale / warning | `#B3261E` | | discount badge, "only N left" |

## Typography
- Headings: **Lora** 500–700 (`--font-lora`), `font-semibold`, tracking -0.01em, `text-wrap: balance`.
- Body: **Nunito Sans** (`--font-nunito-sans`), base 16px, line-height 1.5+.
- Tamil / Hindi: Noto Sans Tamil / Devanagari as fallbacks after both fonts; headings get line-height 1.3
  and break anywhere.
- Kicker (`.eyebrow`): 12px bold uppercase, tracking .16em, earth brown, with a small leaf icon.
- Section rule (`.rule`): a short hand-drawn gold wave under headings.

## Shapes and depth
- Radius: buttons and chips fully round (pill); cards 20–22px; image wells 16px; hero picture `.blob`
  (organic 42/58% radius). Legacy `rounded-md/lg` → 16px, small radii → 10px.
- Shadow: `--shadow-soft` = `0 8px 32px -12px rgb(28 74 32 / .18), 0 2px 6px -2px rgb(28 74 32 / .06)`.
- Dark green bands (footer) start with a `.wave-top` edge.
- Decorative blobs: large soft SVG shapes in `leaf-100` / `grain-100` behind the hero and 404.

## Components
- `.btn-primary`: leaf-700, white bold text, pill, min height 44px, soft green shadow, 200ms ease-out.
- `.btn-accent`: millet gold with dark text. `.btn-ghost`: white/70, leaf-200 border, leaf-800 text.
- `.input`: 44px min height, 16px radius, leaf focus ring. `.label`: 13px bold, sentence case.
- Product card: 22px card, 16px leaf-50 image well inset 8px, pill badges, Lora name, bold green price,
  lifts 2px on hover.
- Category tile: white card + tinted well (leaf / gold / sky / clay / sage / oat in turn).
- Header: beige blur bar, pill search box, category links as rounded pills that tint leaf-50 on hover.

## Motion
- 150–300ms, ease-out; hover lift max 2px; no bouncing. `prefers-reduced-motion` turns all motion off
  (globals.css).

## Imagery
- Lifestyle photos from Higgsfield, prompts in `docs/art-prompts/higgsfield-prompts.md` (natural daylight, beige and
  leaf green, no text, never AI product packs). Home hero picks up `public/brand/hero/hero.webp` when present.

## Pre-delivery checklist (from the skill)
- [ ] No emoji used as icons (SVG only)
- [ ] `cursor-pointer` on everything clickable; hover states 150–300ms
- [ ] Text contrast 4.5:1 minimum; focus rings visible for keyboard users
- [ ] `prefers-reduced-motion` respected
- [ ] Responsive at 375, 768, 1024 and 1440px; no horizontal scroll; touch targets 44px
