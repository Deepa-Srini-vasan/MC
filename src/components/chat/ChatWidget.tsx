import { getSettings } from "@/lib/core/settings";
import { getStoreContent, waHref } from "@/lib/content/storeContent";
import { ChatPanel } from "./ChatPanel";

/**
 * Store chat button (bottom right of every store page), mounted by the storefront layout.
 * Off with Settings → "Chat on the store". Nothing is fetched until the visitor opens it,
 * unless they've chatted recently on this device (then it checks for replies once a minute).
 */
export async function ChatWidget() {
  const [s, c] = await Promise.all([getSettings(), getStoreContent()]);
  if (!s.chatOn) return null;
  return <ChatPanel openHour={s.chatOpenHour} closeHour={s.chatCloseHour} whatsappHref={waHref(c.whatsapp) || null} />;
}
