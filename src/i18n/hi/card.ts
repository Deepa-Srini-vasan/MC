// Draft translations — have a native speaker review before launch.
import type { NS } from "../types";

const card: NS<"card"> = {
  bought: { one: "पिछले 30 दिनों में {count} ने खरीदा", other: "पिछले 30 दिनों में {count} ने खरीदा" },
  sizes: "पैक साइज़",
  addLabel: "{name}, {size} कार्ट में डालें",
  notifyLabel: "{name} वापस आने पर मुझे बताएँ",
  offer: {
    buyGet: "{buy} खरीदें, {get} पाएँ",
    extraOff: "अतिरिक्त {pct}% छूट",
    cartPct: "कार्ट में {pct}% छूट",
    cartFlat: "कार्ट में {amount} की छूट",
    freeGift: "मुफ़्त तोहफ़ा ऑफ़र",
  },
  image: {
    pack: "{name} पैक",
    tagline: "मिलेट की अच्छाई",
  },
  quick: {
    open: "झलक देखें",
    openFor: "झलक देखें: {name}",
    failed: "यह उत्पाद लोड नहीं हो सका। कृपया फिर से कोशिश करें।",
    pack: "पैक साइज़",
    inclTax: "सभी टैक्स शामिल",
    notify: "वापस आने पर बताएँ",
    details: "पूरी जानकारी देखें",
    rated: { one: "{avg} ({count} रिव्यू)", other: "{avg} ({count} रिव्यू)" },
    veg: "शाकाहारी",
  },
  wishlist: {
    failed: "विशलिस्ट अपडेट नहीं हो सकी। कृपया फिर से कोशिश करें।",
    saved: "{name} आपकी विशलिस्ट में सेव हो गया",
    savedDevice: "{name} इस डिवाइस पर आपकी विशलिस्ट में सेव हो गया",
    removed: "{name} आपकी विशलिस्ट से हटा दिया गया",
    removeLabel: "{name} को विशलिस्ट से हटाएँ",
    saveLabel: "{name} को विशलिस्ट में सेव करें",
    savedTitle: "विशलिस्ट में सेव है",
    save: "विशलिस्ट में सेव करें",
    savedShort: "सेव है",
    link: { one: "विशलिस्ट, {count} आइटम", other: "विशलिस्ट, {count} आइटम" },
  },
  recent: {
    kicker: "आपने देखा",
    title: "हाल ही में देखे गए",
  },
};

export default card;
