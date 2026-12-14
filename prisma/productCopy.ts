/**
 * Real product copy, adapted from the old nutrifoodzee.com product pages.
 * Kept to plain facts about grains, taste and use: no health or nutrition claims.
 * Ingredients are only filled in where the old site printed the full list; the rest
 * (and every allergen line) still need the text from the pack label.
 * Used by seed.ts; slugs missing here keep the placeholder copy.
 */
export type ProductCopy = { description: string; ingredients?: string; howToCook?: string | null };

export const PRODUCT_COPY: Record<string, ProductCopy> = {
  "black-rice-noodles": {
    description:
      "Noodles made from three sprouted heritage rices of Tamil Nadu: Karuppu Kavuni, Kattuyanam and Karunguruvai. " +
      "Cluster bean powder and a little tapioca flour give them a firm, springy bite without maida or synthetic gums, and they are made with cold-pressed coconut oil. " +
      "No artificial colours, no preservatives and no MSG. The deep purple-black colour comes from the rice itself.",
    howToCook:
      "Boil for 4–6 minutes, drain and rinse with cold water. Toss with colourful vegetables and a ginger-soy dressing, or add to a hot broth.",
  },
  "berrybeet-muesli": {
    description:
      "A bright, crunchy multigrain muesli with beetroot and mixed berries. Its gentle sweetness comes from the fruit and beetroot, with no refined sugar added. " +
      "Soak it in milk for a few minutes and the beetroot turns the milk a pretty pink.",
    howToCook:
      "Pour into a bowl with hot or cold milk (dairy or plant-based) and let it soak for 5–10 minutes. Top with fresh fruit or seeds.",
  },
  "black-rice-choco-crunch": {
    description:
      "A crispy chocolate breakfast cereal made with 30% black rice flour and a 27% blend of ragi, jowar and black rice. " +
      "Sweetened with palm jaggery, jaggery and kakvi, and coated in cocoa with natural vanilla and chocolate flavours. A crunchy bowl the whole family can share.",
    ingredients:
      "Black rice flour (30%), supergrain blend (27%) [ragi, jowar, black rice], cocoa powder, palm jaggery powder, jaggery powder, rice bran oil, salt. " +
      "Coating: kakvi, cocoa powder, rosemary water, natural vanilla and chocolate flavours, rice bran oil, salt.",
    howToCook:
      "Add to hot or cold milk for a chocolatey breakfast, or enjoy straight from the pack as a crunchy snack.",
  },
  "blackrice-choco-bites": {
    description:
      "Crunchy outside, chocolatey inside. Crisp multigrain pillows of black rice, ragi, jowar and foxtail millet with a smooth chocolate filling, " +
      "sweetened with palm jaggery, jaggery and palmyra powder. Good for breakfast, school snack boxes and chocolate cravings.",
    ingredients:
      "Outer shell: jowar flour (15%), palm jaggery powder (12%), black rice flour (10%), ragi flour (10%), jaggery powder (10%), cocoa powder (8.5%), rice flour (7%), " +
      "foxtail millet flour (5%), palmyra powder (5%), rice bran oil, salt. Filling: kakvi, cocoa powder, salt, rice bran oil, chocolate.",
    howToCook:
      "Add to hot or cold milk, eat straight from the pack, or sprinkle over ice cream, yoghurt or a smoothie bowl.",
  },
  "almond-little-hearts": {
    description:
      "Heart-shaped multigrain cookies made with little millet, crunchy almonds and the mellow sweetness of jaggery. " +
      "Tuck a few into a lunchbox for a sweet surprise, or enjoy their nutty crunch with evening chai.",
  },
  "noodles-combo-5": {
    description:
      "Five Nutri Foodzee Hakka noodle varieties in one box, each made from a different grain or seed blend: browntop millet, moth beans, quinoa with spinach, chia seed and black rice. " +
      "Perfect for tossing with colourful vegetables and your favourite sauces, and a different noodle night every time.",
    ingredients: "See the ingredient list on each pack in the combo.",
    howToCook: "Cook each variety as shown on its pack, then stir-fry with vegetables, season and serve.",
  },
  "pasta-combo-5": {
    description:
      "Five Nutri Foodzee pasta varieties made with traditional rices and pulses: Poongar rice, Navara rice, moth beans, cowpeas and brown channa. " +
      "Brings variety to quick lunches, family dinners and your own pasta recipes.",
    ingredients: "See the ingredient list on each pack in the combo.",
    howToCook: "Cook each variety as shown on its pack and pair with tomato sauce, pesto or sautéed vegetables.",
  },
  "seven-days-seven-snacks": {
    description:
      "A different snack for every day of the week: Ragi Choco Chip Cookies, Black Kavuni Bytes, Jowar Strawberry Fills, Almond Hearts, Coconut Buds, Quinoa Masala Munch and Blackrice Choco Fills. " +
      "A mix of sweet and savoury favourites for tea breaks, snack boxes and sharing.",
    ingredients: "See the ingredient list on each pack in the combo.",
  },
};
