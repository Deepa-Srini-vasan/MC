/** English source strings: card (product cards, quick view, wishlist heart, recently viewed). */
const card = {
  bought: { one: "{count} bought in the last 30 days", other: "{count} bought in the last 30 days" },
  sizes: "Pack sizes",
  addLabel: "Add {name}, {size}, to cart",
  notifyLabel: "Notify me when {name} is back in stock",
  /** Offer badges on cards (built from the offer rule). */
  offer: {
    buyGet: "Buy {buy} Get {get}",
    extraOff: "Extra {pct}% off",
    cartPct: "{pct}% off in cart",
    cartFlat: "{amount} off in cart",
    freeGift: "Free gift offer",
  },
  image: {
    pack: "{name} pack",
    tagline: "Millet goodness",
  },
  quick: {
    open: "Quick view",
    openFor: "Quick view: {name}",
    failed: "Couldn’t load this product. Please try again.",
    pack: "Pack size",
    inclTax: "Inclusive of all taxes",
    notify: "Notify me when back",
    details: "View full details",
    rated: { one: "{avg} ({count} review)", other: "{avg} ({count} reviews)" },
    veg: "Vegetarian",
  },
  wishlist: {
    failed: "Couldn’t update your wishlist. Please try again.",
    saved: "{name} saved to your wishlist",
    savedDevice: "{name} saved to your wishlist on this device",
    removed: "{name} removed from your wishlist",
    removeLabel: "Remove {name} from wishlist",
    saveLabel: "Save {name} to wishlist",
    savedTitle: "Saved to wishlist",
    save: "Save to wishlist",
    savedShort: "Saved",
    link: { one: "Wishlist, {count} item", other: "Wishlist, {count} items" },
  },
  recent: {
    kicker: "Pick up where you left off",
    title: "Recently viewed",
  },
};

export default card;
