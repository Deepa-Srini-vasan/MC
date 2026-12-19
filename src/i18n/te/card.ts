// Draft translations — have a native speaker review before launch.
import type { NS } from "../types";

const card: NS<"card"> = {
  bought: { one: "గత 30 రోజుల్లో {count} కొన్నారు", other: "గత 30 రోజుల్లో {count} కొన్నారు" },
  sizes: "ప్యాక్ సైజులు",
  addLabel: "{name}, {size}, కార్ట్‌కి జోడించండి",
  notifyLabel: "{name} మళ్ళీ స్టాక్‌లోకి వచ్చినప్పుడు నాకు తెలియజేయండి",
  offer: {
    buyGet: "{buy} కొంటే {get} ఉచితం",
    extraOff: "అదనంగా {pct}% తగ్గింపు",
    cartPct: "కార్ట్‌లో {pct}% తగ్గింపు",
    cartFlat: "కార్ట్‌లో {amount} తగ్గింపు",
    freeGift: "ఉచిత బహుమతి ఆఫర్",
  },
  image: {
    pack: "{name} ప్యాక్",
    tagline: "సిరిధాన్యాల మంచితనం",
  },
  quick: {
    open: "త్వరిత వీక్షణ",
    openFor: "త్వరిత వీక్షణ: {name}",
    failed: "ఈ ఉత్పత్తిని లోడ్ చేయలేకపోయాం. దయచేసి మళ్ళీ ప్రయత్నించండి.",
    pack: "ప్యాక్ సైజు",
    inclTax: "అన్ని పన్నులతో కలిపి",
    notify: "తిరిగి వచ్చినప్పుడు తెలియజేయండి",
    details: "పూర్తి వివరాలు చూడండి",
    rated: { one: "{avg} ({count} రివ్యూ)", other: "{avg} ({count} రివ్యూలు)" },
    veg: "శాకాహారం",
  },
  wishlist: {
    failed: "మీ విష్‌లిస్ట్‌ను అప్‌డేట్ చేయలేకపోయాం. దయచేసి మళ్ళీ ప్రయత్నించండి.",
    saved: "{name} మీ విష్‌లిస్ట్‌లో సేవ్ అయింది",
    savedDevice: "{name} ఈ డివైస్‌లో మీ విష్‌లిస్ట్‌లో సేవ్ అయింది",
    removed: "{name} మీ విష్‌లిస్ట్ నుండి తీసివేయబడింది",
    removeLabel: "{name} ను విష్‌లిస్ట్ నుండి తీసివేయండి",
    saveLabel: "{name} ను విష్‌లిస్ట్‌లో సేవ్ చేయండి",
    savedTitle: "విష్‌లిస్ట్‌లో సేవ్ అయింది",
    save: "విష్‌లిస్ట్‌లో సేవ్ చేయండి",
    savedShort: "సేవ్ అయింది",
    link: { one: "విష్‌లిస్ట్, {count} వస్తువు", other: "విష్‌లిస్ట్, {count} వస్తువులు" },
  },
  recent: {
    kicker: "మీరు ఆపిన చోటు నుండి కొనసాగించండి",
    title: "ఇటీవల చూసినవి",
  },
};

export default card;
