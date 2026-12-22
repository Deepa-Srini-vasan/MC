# Design sources (not deployed)

Full-size artwork the website's pictures are made from. Nothing here is served on the site:
the site uses smaller WebP copies in `public/`. Every picture is lossless WebP, so no quality
is lost compared with the original PNGs.

| Folder | What is in it | Used to make |
|---|---|---|
| `originals/` | The client's original artwork (icon sets, cards, panoramas). | `public/brand/icons/`, `public/brand/admin/` |
| `source-art/` | Pictures the scripts cut site art from: footer, hero, home valley, princess. Put a large Nutri Foodzee logo here as `nutri-foodzee-logo-large.png` for sharper app icons. | `scripts/art/cut-footer.mjs`, `scripts/art/cut-hero-front.mjs`, `scripts/art/make-hero-clip.sh`, `scripts/art/make-app-icons.mjs` |
| `story/` | Full-size pictures for the story book "Princess Milli and the Millet Friends of Milletopia" (cover, s01–s16, friends-bg, back, 10 friend portraits, character sheet). | `public/story/*.webp` (1200×1500 pages, 600×600 portraits) |
| `system/MASTER.md` | The storefront design rules: colours, fonts, shapes. | `src/app/globals.css` (`.theme-organic`) |

File names are lowercase with dashes. Pictures and clips that are no longer used were moved
out of the project, to `../nutrifoodzee-unused` (next to this project folder).
