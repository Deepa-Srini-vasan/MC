/**
 * English storefront strings — the source of truth. Keys added here must also be added to
 * ta.ts / hi.ts (tsc fails otherwise); empty translations fall back to English at run time.
 * One file per area in ./en/*.ts.
 */
import common from "./en/common";
import header from "./en/header";
import footer from "./en/footer";
import home from "./en/home";
import catalog from "./en/catalog";
import card from "./en/card";
import promo from "./en/promo";
import compare from "./en/compare";
import product from "./en/product";
import recipes from "./en/recipes";
import boxes from "./en/boxes";
import giftCards from "./en/giftCards";
import cart from "./en/cart";
import checkout from "./en/checkout";
import auth from "./en/auth";
import api from "./en/api";
import account from "./en/account";
import order from "./en/order";
import b2b from "./en/b2b";
import recs from "./en/recs";
import privacy from "./en/privacy";
import faq from "./en/faq";
import chat from "./en/chat";
import game from "./en/game";
import story from "./en/story";

export const en = {
  common,
  header,
  footer,
  home,
  catalog,
  card,
  promo,
  compare,
  product,
  recipes,
  boxes,
  giftCards,
  cart,
  checkout,
  auth,
  api,
  account,
  order,
  b2b,
  recs,
  privacy,
  faq,
  chat,
  game,
  story,
};

export type Messages = typeof en;
