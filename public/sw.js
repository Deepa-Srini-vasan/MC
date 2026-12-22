/* Nutri Foodzee service worker (installable app + offline page).
 *
 * - Registered only in production, from the storefront layouts (src/components/pwa/RegisterSW.tsx).
 * - Pages: network first. Only public catalogue pages (home, categories, products, recipes,
 *   policies) are kept for offline reading; when offline and not cached, /offline is shown.
 * - Next.js build files (/_next/static, content-hashed) are cache-first; our images and icons
 *   are served from cache and refreshed in the background.
 * - PRIVACY: nothing under /api, /admin, /checkout, /account, /pay, /order (and other signed-in
 *   or one-off pages listed in PRIVATE) is ever intercepted or cached. Those requests go straight
 *   to the network exactly as if there were no service worker, so the admin panel is unaffected.
 * - Push notifications (src/lib/messaging/webPush.ts): shows the title/body sent by the server; tapping opens
 *   the page it names (this site only), reusing an open tab when there is one.
 * Bump VERSION to drop old caches after changing this file.
 */
const VERSION = "v4";
const SHELL = `mc-shell-${VERSION}`;
const PAGES = `mc-pages-${VERSION}`;
const ASSETS = `mc-assets-${VERSION}`;
const OFFLINE_URL = "/offline";
const SHELL_FILES = [OFFLINE_URL, "/manifest.webmanifest", "/icons/icon-192.png", "/brand/nutri-foodzee-logo.webp", "/world/princess-dreaming.webp"];

const PRIVATE = [
  "/api", "/admin", "/checkout", "/account", "/pay", "/order", "/login", "/b2b", "/invoice", "/cart",
  "/track", "/subscribe", "/unsubscribe", "/business/register", "/gift-cards/redeem",
];
const PUBLIC_PAGES = [/^\/$/, /^\/c\//, /^\/p\//, /^\/recipes(\/|$)/, /^\/policies\//, /^\/search$/];
const MAX_PAGES = 40;

const isPrivate = (path) => PRIVATE.some((p) => path === p || path.startsWith(p + "/"));

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(SHELL).then((c) => c.addAll(SHELL_FILES.map((u) => new Request(u, { cache: "reload", credentials: "omit" })))).then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("mc-") && ![SHELL, PAGES, ASSETS].includes(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

async function trim(cacheName, max) {
  const c = await caches.open(cacheName);
  const keys = await c.keys();
  for (let i = 0; i < keys.length - max; i++) await c.delete(keys[i]);
}

async function pageNetworkFirst(request, url) {
  const cacheable = PUBLIC_PAGES.some((re) => re.test(url.pathname)) && !url.searchParams.has("preview");
  try {
    const res = await fetch(request);
    if (cacheable && res.ok && res.type === "basic") {
      const copy = res.clone();
      caches.open(PAGES).then((c) => c.put(url.pathname + url.search, copy)).then(() => trim(PAGES, MAX_PAGES));
    }
    return res;
  } catch {
    const cached = cacheable ? await caches.match(url.pathname + url.search, { cacheName: PAGES }) : null;
    return cached || (await caches.match(OFFLINE_URL, { cacheName: SHELL })) || Response.error();
  }
}

async function cacheFirst(request) {
  const cached = await caches.match(request, { cacheName: ASSETS });
  if (cached) return cached;
  const res = await fetch(request);
  if (res.ok && res.type === "basic") {
    const copy = res.clone();
    caches.open(ASSETS).then((c) => c.put(request, copy));
  }
  return res;
}

async function staleWhileRevalidate(request) {
  const cached = await caches.match(request, { cacheName: ASSETS });
  const network = fetch(request)
    .then((res) => {
      if (res.ok && res.type === "basic") {
        const copy = res.clone();
        caches.open(ASSETS).then((c) => c.put(request, copy));
      }
      return res;
    })
    .catch(() => cached || Response.error());
  return cached || network;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (isPrivate(url.pathname)) return; // straight to the network, never cached
  if (request.headers.has("range")) return; // video
  // Next.js client-side navigation / prefetch data: always live.
  if (request.headers.get("RSC") || url.searchParams.has("_rsc") || request.headers.get("Next-Router-Prefetch")) return;

  if (request.mode === "navigate") {
    event.respondWith(pageNetworkFirst(request, url));
    return;
  }
  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(cacheFirst(request));
    return;
  }
  if (/^\/(icons|brand|story|world)\//.test(url.pathname) && /\.(png|webp|jpg|jpeg|svg|ico)$/.test(url.pathname)) {
    event.respondWith(staleWhileRevalidate(request));
  }
});

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: "Nutri Foodzee", body: event.data ? event.data.text() : "" };
  }
  const title = String(data.title || "Nutri Foodzee").slice(0, 80);
  event.waitUntil(
    self.registration.showNotification(title, {
      body: String(data.body || "").slice(0, 240),
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      tag: data.tag || undefined,
      data: { url: typeof data.url === "string" && data.url.startsWith("/") && !data.url.startsWith("//") ? data.url : "/" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || "/", self.location.origin);
  if (target.origin !== self.location.origin) return;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      const open = list.find((c) => new URL(c.url).origin === self.location.origin);
      if (open) return open.navigate(target.href).then((c) => (c || open).focus());
      return self.clients.openWindow(target.href);
    }),
  );
});
