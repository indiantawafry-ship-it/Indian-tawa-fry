/* Indian Tawa Fry POS: lets the offline screens open with no internet.
 *  - keeps a copy of Offline Billing (manager PC) and Offline Orders (captain phone) and the
 *    files they need (saved while online)
 *  - with no internet, captain screens open Offline Orders, every other POS page Offline Billing
 *  - everything else (data, logins, other screens) still goes to the server as normal */
const CACHE = 'itf-offline-v3';
const OFFLINE_PAGE = '/offline-billing';
const ORDERS_PAGE = '/offline-orders';
const PAGES = [OFFLINE_PAGE, ORDERS_PAGE];
// Captain screens fall back to Offline Orders, everything else to Offline Billing
const fallbackFor = (path) => (path.startsWith('/waiter') || path === ORDERS_PAGE ? ORDERS_PAGE : OFFLINE_PAGE);
const ICONS = ['/favicon.ico', '/icon-192.png', '/icon-512.png', '/apple-touch-icon.png'];

// Save both offline pages and every script / style they load
async function precache() {
  const cache = await caches.open(CACHE);
  let assets = [];
  for (const page of PAGES) {
    try {
      const res = await fetch(page, { credentials: 'include', cache: 'no-store' });
      if (!res.ok || res.redirected) continue;
      const html = await res.clone().text();
      await cache.put(page, res);
      assets = assets.concat(html.match(/\/_next\/static\/[^"'\\\s)]+/g) || []);
    } catch { /* try next time */ }
  }
  assets = [...new Set(assets)];
  if (!assets.length) return false;
  await Promise.all([...assets, ...ICONS].map(async (a) => {
    if (await cache.match(a)) return;
    try { const r = await fetch(a); if (r.ok) await cache.put(a, r); } catch { /* try next time */ }
  }));
  // Drop files of older versions of the app
  const keep = new Set([...PAGES, ...assets, ...ICONS]);
  for (const req of await cache.keys()) {
    const path = new URL(req.url).pathname;
    if (path.startsWith('/_next/static/') && !keep.has(path)) await cache.delete(req);
  }
  return true;
}

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(precache().catch(() => {}));
});
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});
// The POS asks for a refresh now and then while online (new menu screen version after an update)
self.addEventListener('message', (e) => {
  if (e.data === 'precache') e.waitUntil(precache().catch(() => {}));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // App files never change once published: use the saved copy when there is one
  if (url.pathname.startsWith('/_next/static/')) {
    e.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const hit = await cache.match(req);
      if (hit) return hit;
      const r = await fetch(req);
      if (r.ok) cache.put(req, r.clone());
      return r;
    })());
    return;
  }

  // Opening a page: the server when online; with no internet, the saved Offline Billing page
  if (req.mode === 'navigate') {
    e.respondWith((async () => {
      try {
        const r = await fetch(req);
        if (PAGES.includes(url.pathname) && r.ok && !r.redirected) (await caches.open(CACHE)).put(url.pathname, r.clone());
        return r;
      } catch {
        const cache = await caches.open(CACHE);
        const want = fallbackFor(url.pathname);
        const page = (await cache.match(want)) ? want : PAGES.find(p => p !== want);
        const saved = await cache.match(page);
        if (!saved) {
          return new Response(
            '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>No internet</title>'
            + '<body style="font-family:sans-serif;padding:24px"><h2>No internet</h2><p>The offline screen is not ready on this device yet. '
            + 'Open the POS once while the internet works.</p></body>',
            { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
        }
        return url.pathname === page ? saved : Response.redirect(page, 302);
      }
    })());
    return;
  }

  if (ICONS.includes(url.pathname)) {
    e.respondWith(caches.open(CACHE).then(async (cache) => (await cache.match(req)) || fetch(req)));
  }
});
