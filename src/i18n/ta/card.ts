// Draft translations — have a native speaker review before launch.
import type { NS } from "../types";

const card: NS<"card"> = {
  bought: { one: "கடந்த 30 நாளில் {count} பேர் வாங்கினர்", other: "கடந்த 30 நாளில் {count} பேர் வாங்கினர்" },
  sizes: "பேக் அளவுகள்",
  addLabel: "{name}, {size} ஐக் கூடையில் சேர்க்கவும்",
  notifyLabel: "{name} மீண்டும் வந்ததும் எனக்குத் தெரிவி",
  offer: {
    buyGet: "{buy} வாங்கினால் {get} இலவசம்",
    extraOff: "கூடுதல் {pct}% தள்ளுபடி",
    cartPct: "கூடையில் {pct}% தள்ளுபடி",
    cartFlat: "கூடையில் {amount} தள்ளுபடி",
    freeGift: "இலவசப் பரிசு சலுகை",
  },
  image: {
    pack: "{name} பேக்",
    tagline: "சிறுதானிய நலம்",
  },
  quick: {
    open: "விரைவுப் பார்வை",
    openFor: "விரைவுப் பார்வை: {name}",
    failed: "இந்தப் பொருளை ஏற்ற முடியவில்லை. மீண்டும் முயற்சிக்கவும்.",
    pack: "பேக் அளவு",
    inclTax: "அனைத்து வரிகளும் உட்பட",
    notify: "மீண்டும் வந்ததும் தெரிவி",
    details: "முழு விவரங்களைப் பார்க்க",
    rated: { one: "{avg} ({count} மதிப்புரை)", other: "{avg} ({count} மதிப்புரைகள்)" },
    veg: "சைவம்",
  },
  wishlist: {
    failed: "விருப்பப் பட்டியலைப் புதுப்பிக்க முடியவில்லை. மீண்டும் முயற்சிக்கவும்.",
    saved: "{name} உங்கள் விருப்பப் பட்டியலில் சேர்க்கப்பட்டது",
    savedDevice: "{name} இந்தச் சாதனத்தில் உங்கள் விருப்பப் பட்டியலில் சேர்க்கப்பட்டது",
    removed: "{name} விருப்பப் பட்டியலிலிருந்து நீக்கப்பட்டது",
    removeLabel: "{name}-ஐ விருப்பப் பட்டியலிலிருந்து நீக்கு",
    saveLabel: "{name}-ஐ விருப்பப் பட்டியலில் சேர்",
    savedTitle: "விருப்பப் பட்டியலில் உள்ளது",
    save: "விருப்பப் பட்டியலில் சேர்",
    savedShort: "சேர்க்கப்பட்டது",
    link: { one: "விருப்பப் பட்டியல், {count} பொருள்", other: "விருப்பப் பட்டியல், {count} பொருட்கள்" },
  },
  recent: {
    kicker: "நீங்கள் பார்த்தவை",
    title: "சமீபத்தில் பார்த்தவை",
  },
};

export default card;
