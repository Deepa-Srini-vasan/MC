// Draft translations — have a native speaker review before launch.
import type { NS } from "../types";

const card: NS<"card"> = {
  bought: { one: "കഴിഞ്ഞ 30 ദിവസത്തിൽ {count} പേർ വാങ്ങി", other: "കഴിഞ്ഞ 30 ദിവസത്തിൽ {count} പേർ വാങ്ങി" },
  sizes: "പായ്ക്ക് വലുപ്പങ്ങൾ",
  addLabel: "{name}, {size}, കാർട്ടിലേക്ക് ചേർക്കുക",
  notifyLabel: "{name} വീണ്ടും സ്റ്റോക്കിൽ വരുമ്പോൾ എന്നെ അറിയിക്കുക",
  offer: {
    buyGet: "{buy} വാങ്ങൂ {get} നേടൂ",
    extraOff: "അധികമായി {pct}% ഇളവ്",
    cartPct: "കാർട്ടിൽ {pct}% ഇളവ്",
    cartFlat: "കാർട്ടിൽ {amount} ഇളവ്",
    freeGift: "സൗജന്യ സമ്മാന ഓഫർ",
  },
  image: {
    pack: "{name} പായ്ക്ക്",
    tagline: "ചെറുധാന്യങ്ങളുടെ നന്മ",
  },
  quick: {
    open: "പെട്ടെന്ന് കാണുക",
    openFor: "പെട്ടെന്ന് കാണുക: {name}",
    failed: "ഈ ഉൽപ്പന്നം ലോഡ് ചെയ്യാനായില്ല. ദയവായി വീണ്ടും ശ്രമിക്കുക.",
    pack: "പായ്ക്ക് വലുപ്പം",
    inclTax: "എല്ലാ നികുതികളും ഉൾപ്പെടെ",
    notify: "തിരികെ വരുമ്പോൾ എന്നെ അറിയിക്കുക",
    details: "മുഴുവൻ വിവരങ്ങളും കാണുക",
    rated: { one: "{avg} ({count} റിവ്യൂ)", other: "{avg} ({count} റിവ്യൂകൾ)" },
    veg: "വെജിറ്റേറിയൻ",
  },
  wishlist: {
    failed: "നിങ്ങളുടെ വിഷ്‌ലിസ്റ്റ് അപ്ഡേറ്റ് ചെയ്യാനായില്ല. ദയവായി വീണ്ടും ശ്രമിക്കുക.",
    saved: "{name} നിങ്ങളുടെ വിഷ്‌ലിസ്റ്റിൽ സേവ് ചെയ്തു",
    savedDevice: "{name} ഈ ഉപകരണത്തിലെ നിങ്ങളുടെ വിഷ്‌ലിസ്റ്റിൽ സേവ് ചെയ്തു",
    removed: "{name} നിങ്ങളുടെ വിഷ്‌ലിസ്റ്റിൽ നിന്ന് നീക്കം ചെയ്തു",
    removeLabel: "{name} വിഷ്‌ലിസ്റ്റിൽ നിന്ന് നീക്കം ചെയ്യുക",
    saveLabel: "{name} വിഷ്‌ലിസ്റ്റിൽ സേവ് ചെയ്യുക",
    savedTitle: "വിഷ്‌ലിസ്റ്റിൽ സേവ് ചെയ്തു",
    save: "വിഷ്‌ലിസ്റ്റിൽ സേവ് ചെയ്യുക",
    savedShort: "സേവ് ചെയ്തു",
    link: { one: "വിഷ്‌ലിസ്റ്റ്, {count} ഇനം", other: "വിഷ്‌ലിസ്റ്റ്, {count} ഇനങ്ങൾ" },
  },
  recent: {
    kicker: "നിർത്തിയിടത്തുനിന്ന് തുടരൂ",
    title: "അടുത്തിടെ കണ്ടവ",
  },
};

export default card;
