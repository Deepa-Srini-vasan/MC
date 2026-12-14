// Draft translations — have a native speaker review before launch.
import type { NS } from "../types";

const compare: NS<"compare"> = {
  toggle: {
    compare: "तुलना करें",
    full: "आप ज़्यादा से ज़्यादा {max} उत्पादों की तुलना कर सकते हैं। पहले एक हटाएँ।",
    label: "{name} की तुलना करें",
  },
  tray: {
    open: "तुलना करें ({count})",
    pickOne: "तुलना के लिए एक और चुनें",
    clear: "हटाएँ",
    clearLabel: "तुलना सूची खाली करें",
    remove: "{name} को तुलना से हटाएँ",
    region: "तुलना के लिए उत्पाद",
  },
  removeFromPage: "{name} को तुलना से हटाएँ",
  page: {
    title: "उत्पादों की तुलना",
    breadcrumb: "ब्रेडक्रम्ब",
    empty: "तुलना के लिए 2 या 3 उत्पाद चुनें: किसी भी उत्पाद पर “तुलना करें” पर टिक करें।",
    shop: "सभी उत्पाद देखें",
    product: "उत्पाद",
    price: "कीमत",
    per100: "प्रति 100 ग्रा कीमत",
    packs: "पैक साइज़",
    millet: "मिलेट",
    diet: "आहार और फ़ायदे",
    nutrition: "पोषण (प्रति 100 ग्रा)",
    rating: "रेटिंग",
    ingredients: "सामग्री",
    allergens: "एलर्जी तत्व",
    shelfLife: "शेल्फ़ लाइफ़",
    noRating: "अभी कोई रिव्यू नहीं",
    reviews: { one: "{count} रिव्यू", other: "{count} रिव्यू" },
    months: { one: "{count} महीना", other: "{count} महीने" },
    best: "सबसे अच्छा",
    bestValue: "सबसे किफ़ायती",
    note: "पोषण मान पैक पर छपे अनुसार, प्रति 100 ग्रा अनुमानित हैं। “सबसे अच्छा” सबसे ज़्यादा प्रोटीन या फ़ाइबर और सबसे कम चीनी, वसा, संतृप्त वसा या सोडियम को दर्शाता है।",
    vegetarian: "शाकाहारी",
  },
};

export default compare;
