// Draft translations — have a native speaker review before launch.
import type { NS } from "../types";

const card: NS<"card"> = {
  bought: { one: "ಕಳೆದ 30 ದಿನಗಳಲ್ಲಿ {count} ಖರೀದಿಸಲಾಗಿದೆ", other: "ಕಳೆದ 30 ದಿನಗಳಲ್ಲಿ {count} ಖರೀದಿಸಲಾಗಿದೆ" },
  sizes: "ಪ್ಯಾಕ್ ಗಾತ್ರಗಳು",
  addLabel: "{name}, {size}, ಅನ್ನು ಕಾರ್ಟ್‌ಗೆ ಸೇರಿಸಿ",
  notifyLabel: "{name} ಮತ್ತೆ ಸ್ಟಾಕ್‌ನಲ್ಲಿ ಬಂದಾಗ ನನಗೆ ತಿಳಿಸಿ",
  offer: {
    buyGet: "{buy} ಖರೀದಿಸಿ {get} ಪಡೆಯಿರಿ",
    extraOff: "ಹೆಚ್ಚುವರಿ {pct}% ರಿಯಾಯಿತಿ",
    cartPct: "ಕಾರ್ಟ್‌ನಲ್ಲಿ {pct}% ರಿಯಾಯಿತಿ",
    cartFlat: "ಕಾರ್ಟ್‌ನಲ್ಲಿ {amount} ರಿಯಾಯಿತಿ",
    freeGift: "ಉಚಿತ ಉಡುಗೊರೆ ಆಫರ್",
  },
  image: {
    pack: "{name} ಪ್ಯಾಕ್",
    tagline: "ಸಿರಿಧಾನ್ಯದ ಒಳ್ಳೆಯತನ",
  },
  quick: {
    open: "ತ್ವರಿತ ನೋಟ",
    openFor: "ತ್ವರಿತ ನೋಟ: {name}",
    failed: "ಈ ಉತ್ಪನ್ನವನ್ನು ಲೋಡ್ ಮಾಡಲಾಗಲಿಲ್ಲ. ದಯವಿಟ್ಟು ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.",
    pack: "ಪ್ಯಾಕ್ ಗಾತ್ರ",
    inclTax: "ಎಲ್ಲಾ ತೆರಿಗೆಗಳು ಸೇರಿ",
    notify: "ಮತ್ತೆ ಬಂದಾಗ ನನಗೆ ತಿಳಿಸಿ",
    details: "ಪೂರ್ಣ ವಿವರಗಳನ್ನು ನೋಡಿ",
    rated: { one: "{avg} ({count} ವಿಮರ್ಶೆ)", other: "{avg} ({count} ವಿಮರ್ಶೆಗಳು)" },
    veg: "ಸಸ್ಯಾಹಾರಿ",
  },
  wishlist: {
    failed: "ನಿಮ್ಮ ವಿಶ್‌ಲಿಸ್ಟ್ ಅಪ್‌ಡೇಟ್ ಮಾಡಲಾಗಲಿಲ್ಲ. ದಯವಿಟ್ಟು ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.",
    saved: "{name} ಅನ್ನು ನಿಮ್ಮ ವಿಶ್‌ಲಿಸ್ಟ್‌ಗೆ ಉಳಿಸಲಾಗಿದೆ",
    savedDevice: "{name} ಅನ್ನು ಈ ಸಾಧನದಲ್ಲಿ ನಿಮ್ಮ ವಿಶ್‌ಲಿಸ್ಟ್‌ಗೆ ಉಳಿಸಲಾಗಿದೆ",
    removed: "{name} ಅನ್ನು ನಿಮ್ಮ ವಿಶ್‌ಲಿಸ್ಟ್‌ನಿಂದ ತೆಗೆದುಹಾಕಲಾಗಿದೆ",
    removeLabel: "{name} ಅನ್ನು ವಿಶ್‌ಲಿಸ್ಟ್‌ನಿಂದ ತೆಗೆದುಹಾಕಿ",
    saveLabel: "{name} ಅನ್ನು ವಿಶ್‌ಲಿಸ್ಟ್‌ಗೆ ಉಳಿಸಿ",
    savedTitle: "ವಿಶ್‌ಲಿಸ್ಟ್‌ಗೆ ಉಳಿಸಲಾಗಿದೆ",
    save: "ವಿಶ್‌ಲಿಸ್ಟ್‌ಗೆ ಉಳಿಸಿ",
    savedShort: "ಉಳಿಸಲಾಗಿದೆ",
    link: { one: "ವಿಶ್‌ಲಿಸ್ಟ್, {count} ಐಟಂ", other: "ವಿಶ್‌ಲಿಸ್ಟ್, {count} ಐಟಂಗಳು" },
  },
  recent: {
    kicker: "ನೀವು ನಿಲ್ಲಿಸಿದಲ್ಲಿಂದ ಮುಂದುವರಿಸಿ",
    title: "ಇತ್ತೀಚೆಗೆ ನೋಡಿದವು",
  },
};

export default card;
