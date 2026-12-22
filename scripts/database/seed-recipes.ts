/**
 * Adds three sample published recipes (Admin → Recipes & blog). Safe to run again: existing
 * slugs are left alone. Covers are left empty so the store shows its storybook illustration.
 *   npx tsx scripts/database/seed-recipes.ts
 */
import { PrismaClient } from "@prisma/client";

const db = new PrismaClient();

type Seed = {
  slug: string;
  title: string;
  excerpt: string;
  tags: string[];
  products: string[]; // product slugs
  prepMinutes: number;
  cookMinutes: number;
  serves: number;
  ingredients: string[];
  steps: string[];
  body: string;
  daysAgo: number;
};

const RECIPES: Seed[] = [
  {
    slug: "ragi-dosa",
    title: "Crispy Ragi Dosa",
    excerpt: "Lacy, crisp finger-millet dosas with no fermenting needed: ready in 20 minutes for a warm, filling breakfast.",
    tags: ["breakfast", "kids", "gluten-free", "south-indian"],
    products: ["ragi-porridge-mix", "multi-millet-health-mix"],
    prepMinutes: 10,
    cookMinutes: 15,
    serves: 3,
    ingredients: [
      "1 cup ragi (finger millet) flour",
      "¼ cup rice flour",
      "2 tbsp fine rava (semolina) or more rice flour",
      "2 tbsp Nutri Foodzee Multi-Millet Health Mix (optional, for extra goodness)",
      "1 small onion, finely chopped",
      "1 green chilli, finely chopped (skip for little ones)",
      "1 tsp cumin seeds",
      "A few curry leaves and some coriander, chopped",
      "Salt to taste",
      "About 2½ cups water",
      "Oil or ghee for the tawa",
    ],
    steps: [
      "Whisk the ragi flour, rice flour, rava and health mix with the salt and water into a thin, pourable batter (thinner than buttermilk).",
      "Stir in the onion, chilli, cumin, curry leaves and coriander. Let it rest for **10 minutes**.",
      "Heat a dosa tawa until a sprinkle of water sizzles away, then wipe it lightly with oil.",
      "Stir the batter well and pour it from a height, starting from the edges and filling the centre. Don't spread it: the holes make it lacy.",
      "Drizzle oil around the edges and cook on medium heat until the bottom is golden and crisp, about 2–3 minutes.",
      "Fold and serve hot with coconut chutney or sambar. Stir the batter before every dosa.",
    ],
    body: `Ragi is the grain our grandmothers trusted: rich in **calcium**, iron and fibre, and naturally gluten free. This instant dosa needs no grinding or overnight fermenting, so it's perfect for busy school mornings.

## Tips from the castle kitchen
- Keep the batter **thin**: thick batter makes soft, chewy dosas.
- A well-heated tawa is the secret to crispness.
- For kids, skip the chilli and add grated carrot instead.

On days when there's no time even for dosa, a warm bowl of [Ragi Porridge Mix](/p/ragi-porridge-mix) is ready in five minutes.`,
    daysAgo: 6,
  },
  {
    slug: "foxtail-millet-pongal",
    title: "Foxtail Millet Ven Pongal",
    excerpt: "The comforting Tamil breakfast made with foxtail millet: soft, peppery and full of ghee-roasted cashews.",
    tags: ["breakfast", "south-indian", "comfort-food"],
    products: ["foxtail-millet-pasta", "multi-millet-health-mix"],
    prepMinutes: 10,
    cookMinutes: 25,
    serves: 4,
    ingredients: [
      "1 cup foxtail millet (thinai), rinsed and soaked for 20 minutes",
      "⅓ cup split yellow moong dal",
      "4 cups water",
      "Salt to taste",
      "2 tbsp ghee",
      "1 tsp whole black pepper, lightly crushed",
      "1 tsp cumin seeds",
      "1 tbsp ginger, finely chopped",
      "10 cashews",
      "A sprig of curry leaves",
      "A pinch of asafoetida (hing)",
    ],
    steps: [
      "Dry-roast the moong dal in a pressure cooker for 2–3 minutes until it smells nutty.",
      "Add the drained foxtail millet, water and salt. Pressure cook for 3–4 whistles, until soft and mushy.",
      "Heat the ghee in a small pan. Fry the cashews until golden and lift them out.",
      "In the same ghee, add the pepper, cumin, ginger, curry leaves and asafoetida and let them sizzle for a few seconds.",
      "Pour this tempering over the pongal, add the cashews and mash everything together gently. Add a splash of hot water if it's too thick.",
      "Serve warm with coconut chutney and sambar.",
    ],
    body: `Foxtail millet (*thinai*) cooks just like rice but brings more fibre and protein to the plate, and it keeps little tummies full until lunch.

> Pongal thickens as it cools, so loosen it with hot water before serving.

## Make it your own
- Add a handful of green peas or grated carrot with the millet.
- For a richer pongal, finish with an extra spoon of ghee.

Love foxtail millet? The kids will love it as pasta too: try our [Foxtail Millet Pasta](/p/foxtail-millet-pasta) for an easy dinner.`,
    daysAgo: 4,
  },
  {
    slug: "millet-noodle-stir-fry",
    title: "Rainbow Millet Noodle Stir-Fry",
    excerpt: "A 15-minute lunchbox favourite: millet noodles tossed with crunchy vegetables and a light soy-garlic sauce.",
    tags: ["noodles", "kids", "lunchbox", "quick"],
    products: ["ragi-noodles", "black-rice-noodles", "noodles-combo-5"],
    prepMinutes: 10,
    cookMinutes: 10,
    serves: 2,
    ingredients: [
      "1 pack Nutri Foodzee Ragi Noodles or Black Rice Noodles",
      "1 tbsp oil",
      "2 cloves garlic, finely chopped",
      "1 small onion, thinly sliced",
      "1 cup mixed vegetables, thinly sliced (capsicum, carrot, cabbage, beans)",
      "2 spring onions, chopped (keep the greens for the end)",
      "1 tsp soy sauce",
      "1 tsp tomato ketchup",
      "A pinch of black pepper",
      "Salt to taste",
    ],
    steps: [
      "Boil the noodles as shown on the pack, drain, rinse with cold water and toss with a few drops of oil so they don't stick.",
      "Heat the oil in a wide pan or wok on high heat. Add the garlic and fry for a few seconds.",
      "Add the onion and the white part of the spring onions; stir-fry for 1 minute.",
      "Add the vegetables and toss on high heat for 2–3 minutes. They should stay crunchy.",
      "Add the soy sauce, ketchup, pepper and salt, then the noodles. Toss well for a minute until everything is coated.",
      "Finish with the spring onion greens and serve hot (or pack it warm in the lunchbox).",
    ],
    body: `Our millet noodles are made with **no maida and no palm oil**, so you can say yes when the kids ask for noodles again.

## Lunchbox tips
- Cut the vegetables into thin matchsticks so they cook fast and look like a rainbow.
- Add scrambled egg or paneer cubes for extra protein.
- Stock up with the [5 Noodles Combo](/p/noodles-combo-5) and try a different flavour each day.`,
    daysAgo: 2,
  },
];

async function main() {
  const now = Date.now();
  for (const r of RECIPES) {
    if (await db.article.findUnique({ where: { slug: r.slug } })) {
      console.log(`skip ${r.slug} (already exists)`);
      continue;
    }
    const prods = await db.product.findMany({ where: { slug: { in: r.products } }, select: { id: true, slug: true } });
    const productIds = r.products.map((s) => prods.find((p) => p.slug === s)?.id).filter(Boolean).join(",");
    await db.article.create({
      data: {
        slug: r.slug, kind: "RECIPE", title: r.title, excerpt: r.excerpt, body: r.body, tags: r.tags.join(","), productIds,
        prepMinutes: r.prepMinutes, cookMinutes: r.cookMinutes, serves: r.serves,
        ingredients: r.ingredients.join("\n"), steps: r.steps.join("\n"),
        status: "PUBLISHED", publishedAt: new Date(now - r.daysAgo * 86400_000), author: "Nutri Foodzee kitchen",
      },
    });
    console.log(`added ${r.slug} (${productIds.split(",").filter(Boolean).length} products linked)`);
  }
}

main().finally(() => db.$disconnect());
