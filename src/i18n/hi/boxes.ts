// Draft translations — have a native speaker review before launch.
import type { NS } from "../types";

const boxes: NS<"boxes"> = {
  describe: {
    pickFor: "कोई भी {count} सिर्फ {price} में",
    anyPctOff: "कोई भी {count}, {pct}% छूट",
  },
  packs: { one: "{count} पैक", other: "{count} पैक" },
  list: {
    title: "अपना बॉक्स खुद बनाएं",
    description: "अपने पसंदीदा मिलेट पैक चुनें और खास कीमत पर बॉक्स भरें। नूडल्स, स्नैक्स, म्यूसली और भी बहुत कुछ मिलाएं।",
    breadcrumb: "ब्रेडक्रंब",
    crumb: "बॉक्स बनाएं",
    kicker: "मिलाएं और चुनें",
    intro: "एक बॉक्स चुनें, उसे अपने परिवार के पसंदीदा पैक से भरें, और बॉक्स की कीमत आपके कार्ट में लागू हो जाएगी।",
    packsToChoose: { one: "चुनने के लिए {count} पैक", other: "चुनने के लिए {count} पैक" },
    start: "यह बॉक्स बनाएं",
    startLabel: "{name} बनाएं",
    none: "अभी बनाने के लिए कोई बॉक्स नहीं है। जल्द ही दोबारा देखें!",
    shop: "सभी प्रोडक्ट देखें",
    maxEach: "हर पैक ज़्यादा से ज़्यादा {count}",
  },
  page: {
    preview: "स्टाफ प्रीव्यू: यह बॉक्स लाइव नहीं है, इसलिए ग्राहक इसे नहीं देख सकते और इसे कार्ट में नहीं डाला जा सकता।",
    empty: "इस बॉक्स का कोई भी पैक अभी स्टॉक में नहीं है। कृपया जल्द दोबारा देखें।",
    allBoxes: "सभी बॉक्स देखें",
  },
  builder: {
    kicker: "अपना बॉक्स बनाएं",
    picked: "{size} में से {n} चुने",
    pickMore: "{count} और चुनें",
    tooMany: "बॉक्स में फिट करने के लिए {count} हटाएं",
    full: "आपका बॉक्स भर गया!",
    packsTotal: "पैक",
    boxPrice: "बॉक्स की कीमत",
    youSave: "आपकी बचत {amount}",
    pctWhenFull: "बॉक्स भरने पर {pct}% छूट",
    add: "बॉक्स कार्ट में डालें",
    update: "कार्ट में बॉक्स अपडेट करें",
    editing: "आप कार्ट का एक बॉक्स बदल रहे हैं। अपनी पसंद बदलें, फिर बॉक्स अपडेट करें।",
    startAgain: "फिर से शुरू करें",
    addOne: "डालें",
    addOneLabel: "{name} {label} बॉक्स में डालें",
    less: "एक {name} कम करें",
    more: "एक {name} और",
    inBox: "बॉक्स में {count}",
    limit: "सीमा पूरी हो गई",
    view: "विवरण",
    viewLabel: "{name} का विवरण देखें",
    slots: "{size} में से {n} जगह भरी",
    added: "बॉक्स आपके कार्ट में डाल दिया गया",
    updated: "कार्ट में बॉक्स अपडेट हो गया",
  },
};

export default boxes;
