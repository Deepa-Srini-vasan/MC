/**
 * Turns the original hand-built home page (everything below the hero) into Home page builder
 * sections, so the page looks the same but staff can now edit, reorder and schedule it.
 * Skips if any sections already exist (pass --force to add them anyway).
 *
 *   npx tsx scripts/database/seed-home-sections.ts
 */
import { PrismaClient } from "@prisma/client";
import { parseConfig, type SectionType } from "../../src/lib/content/homeSectionTypes";

const db = new PrismaClient();

const SECTIONS: { type: SectionType; title: string; config: Record<string, unknown> }[] = [
  {
    type: "TEXT",
    title: "Intro: The Millet Princess",
    config: {
      style: "princess", headingTag: "h1", eyebrow: "Once upon a time", heading: "The Millet Princess",
      body: "In a golden valley where millet grows on sunny hills, a princess made a promise: food that’s good for children, and tasty enough that they ask for more.",
      buttons: [
        { label: "Visit the royal pantry", link: "/c/all", kind: "primary" },
        { label: "Read her story", link: "#story", kind: "ghost" },
      ],
    },
  },
  {
    type: "BANNER",
    title: "Story: Chapter I",
    config: {
      layout: "split", bg: "none", imageSide: "left", anchor: "story",
      imageUrl: "/story/fields.webp", imageAlt: "Terraced fields of golden and red millet beside a river, with farmers and carts",
      eyebrow: "Chapter I", headline: "The Golden Valley",
      subtext: "High in the hills, where the sun rises over the mountains, lies a valley of golden terraces. Ragi, foxtail, kodo and black rice sway in the breeze, and the valley folk gather the harvest just as their grandparents did.",
    },
  },
  {
    type: "BANNER",
    title: "Story: Chapter II",
    config: {
      layout: "split", bg: "none", imageSide: "right",
      imageUrl: "/story/princess.webp", imageAlt: "The Millet Princess in her crown of millet, smiling from her balcony with her little creature friends",
      eyebrow: "Chapter II", headline: "The Princess’s Promise",
      subtext: "The Millet Princess watched the children of the kingdom fill up on maida and palm oil, and made a promise: every meal from her kitchen would be made with real millets, with no maida, no palm oil and no added MSG. Tasty enough that kids ask for more.",
    },
  },
  {
    type: "BANNER",
    title: "Story: Chapter III",
    config: {
      layout: "split", bg: "none", imageSide: "left",
      imageUrl: "/story/village.webp", imageAlt: "The golden castle village with a waterfall at sunset",
      eyebrow: "Chapter III", headline: "From the Castle Kitchen to Yours",
      subtext: "So the castle kitchen began making millet noodles, pasta, muesli, snacks and health mixes. Today the princess’s recipes are made by MM Nutri Foodzee in Tiruchengode, Tamil Nadu, and sent to families all across India.",
    },
  },
  {
    type: "TEXT",
    title: "The royal promise",
    config: {
      style: "band", eyebrow: "The royal promise", heading: "Six things the princess never breaks her word on",
      imageUrl: "/story/friends.webp", imageAlt: "The princess’s little creature friends on her balcony rail",
      body: [
        "- **Real millets** — Ragi, foxtail, black rice and more in every pack",
        "- **No maida** — No refined flour, ever",
        "- **No palm oil** — Cleaner fats for growing kids",
        "- **No added MSG** — Flavour from real spices",
        "- **Rich in fibre** — Keeps little tummies full",
        "- **100% vegetarian** — Most products are fully vegan",
      ].join("\n"),
    },
  },
  {
    type: "CATEGORIES",
    title: "Treasures of the kingdom",
    config: { eyebrow: "The royal pantry", heading: "Treasures of the kingdom", subtext: "Something tasty for breakfast, lunch and snack time.", categoryIds: [], showImages: true },
  },
  {
    type: "PRODUCTS",
    title: "The princess’s favourites",
    config: { eyebrow: "Loved in the castle", heading: "The princess’s favourites", source: "bestsellers", limit: 8, layout: "grid", seeAllLabel: "See all", seeAllLink: "/c/all" },
  },
  {
    type: "PRODUCTS",
    title: "Royal hampers",
    config: { eyebrow: "Fit for a feast", heading: "Royal hampers", subtext: "Stock up the pantry and pay less per pack.", source: "combos", limit: 12, layout: "grid" },
  },
  {
    type: "BANNER",
    title: "Subscription: Royal delivery",
    config: {
      layout: "split", bg: "night", imageSide: "right",
      imageUrl: "/story/lanterns.webp", imageAlt: "Glowing lanterns and festival bunting hanging from a great tree",
      eyebrow: "Royal delivery", headline: "Never run out of breakfast",
      subtext: "The castle couriers bring your family favourites every month. Save {subscriptionPct}% on every box, and skip, pause or cancel any time.",
      buttonLabel: "Start a subscription", buttonLink: "/c/kids-health-mix",
    },
  },
];

async function main() {
  const existing = await db.homeSection.count();
  if (existing > 0 && !process.argv.includes("--force")) {
    console.log(`${existing} home sections already exist; nothing added (use --force to add the defaults anyway).`);
    return;
  }
  const start = existing ? ((await db.homeSection.aggregate({ _max: { sortOrder: true } }))._max.sortOrder ?? 0) + 10 : 10;
  for (const [i, s] of SECTIONS.entries()) {
    const r = parseConfig(s.type, s.config);
    if (!r.ok) throw new Error(`${s.title}: ${r.error}`);
    await db.homeSection.create({ data: { type: s.type, title: s.title, config: JSON.stringify(r.config), sortOrder: start + i * 10, isActive: true } });
    console.log(`added ${s.type.padEnd(10)} ${s.title}`);
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
