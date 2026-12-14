# Higgsfield image prompts — Nutri Foodzee storefront

These prompts produce lifestyle pictures that match the storefront's **Organic Biophilic** design
(`design-system/nutri-foodzee/MASTER.md`): forest green, earth brown, millet gold and warm beige,
natural daylight, soft and calm.

## Rules for every image

- **Never generate product packs or labels.** Product photos must be photos of the real packs. An AI pack
  with invented text, weights or claims would mislead buyers (Consumer Protection and FSSAI labelling
  rules). Show food in bowls, plates and jars only, with no brand names or logos.
- **No text in the image.** The site puts headings over pictures and translates them into Tamil and
  Hindi, so a picture with words in it can't be translated.
- **No health claims in the scene.** No "sugar-free" signs, measuring tapes or medicine.
- People are generic and AI-made. Don't upload photos of real customers or staff without their
  written consent.
- Keep the look consistent: add the **style line** below to the end of every prompt.

**Style line (paste at the end of each prompt):**

> natural soft daylight from a window, warm beige and leaf-green palette with earthy brown wood and
> clay, shallow depth of field, photorealistic food photography, calm and wholesome mood, no text,
> no logos, no packaging

## Sizes and where each image goes

| # | Image | Aspect ratio | Higgsfield size | Where it goes |
|---|---|---|---|---|
| 1 | Home hero | 5:4 | 2000 × 1600 | Save as `public/brand/hero/hero.webp`. The home page uses it automatically in place of the product packs. |
| 2–4 | Home banners | 16:9 | 1920 × 1080 | Admin → Home page builder → a Banner section → image |
| 5–7 | Recipe photos | 4:3 | 1600 × 1200 | Admin → Articles → the recipe → cover image |
| 8 | Subscribe band | 4:5 | 1200 × 1500 | Admin → Home page builder → the "Subscribe & save" section image |
| 9 | Business / wholesale | 16:9 | 1920 × 1080 | Admin → Home page builder or the Business page banner |
| 10 | Sharing picture (WhatsApp, Facebook) | 1.91:1 | 1200 × 630 | Save as `public/brand/og-home.jpg` and tell the developer to switch the home page's share image to it |

Any format is fine (PNG, JPG or WebP). Drop the files into `public/brand/hero/` and the developer will
convert them to WebP and wire them in.

## Prompts

**1. Home hero — family breakfast**
> A South Indian family of three — mother, father and a young daughter — sharing breakfast at a wooden
> table by a sunny kitchen window; bowls of ragi porridge, a plate of millet dosa and a jar of golden
> millet grains in the foreground; potted curry-leaf and tulsi plants on the sill; everyone relaxed and
> smiling, candid moment

**2. Banner — millet harvest**
> Golden foxtail and finger millet heads swaying in a field at early morning in rural Tamil Nadu, soft
> mist, a woven bamboo basket of harvested grain in the foreground, wide landscape with space on the left
> for a heading

**3. Banner — kids' lunchbox**
> Overhead view of two steel tiffin lunchboxes on a light wooden surface, filled with colourful millet
> noodles with vegetables, small millet laddus and cut fruit; a child's hand reaching in from the edge;
> plenty of empty space on the right for a heading

**4. Banner — pantry shelf**
> A calm home pantry with open wooden shelves holding glass jars of different millets (ragi, foxtail,
> kodo, little millet, black rice), terracotta pots, green trailing plants; warm morning light; empty
> wall space on one side

**5. Recipe — Rainbow Millet Noodle Stir-Fry**
> A wide ceramic bowl of stir-fried millet noodles with red and yellow capsicum, carrots, spring onion
> and sesame seeds, chopsticks resting on the rim, on a sage-green linen napkin, three-quarter angle

**6. Recipe — Foxtail Millet Ven Pongal**
> Creamy foxtail millet ven pongal in a brass bowl topped with ghee, black pepper, cumin, cashews and
> curry leaves, served on a banana leaf with a small bowl of coconut chutney, top-down angle

**7. Recipe — Crispy Ragi Dosa**
> A thin, crisp golden-brown ragi dosa folded on a steel plate with coconut chutney and sambar in small
> bowls, a cast-iron tawa softly blurred in the background, three-quarter angle

**8. Subscribe band — morning routine**
> A mother pouring warm ragi health-mix drink into a glass for her son before school, in a bright
> kitchen with plants, the boy holding a schoolbag, cosy and unhurried morning

**9. Business / wholesale**
> A clean, bright storeroom of a small Indian grocery or café with neat stacks of plain kraft cartons
> and sacks of millet grain, a shop owner checking a clipboard, professional and trustworthy

**10. Sharing picture**
> Flat lay of a spread of millet dishes — ragi dosa, millet noodles, pongal, millet laddus and a bowl of
> muesli with fruit — around a basket of mixed millet grains on a beige linen cloth, space in the centre
