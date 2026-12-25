/* Indian Tawa Fry POS: lets the offline screens open with no internet.
 *  - keeps a copy of Offline Billing (manager PC), Offline Orders (captain phone), Offline Kitchen (tablet) and the
 *    files they need (saved while online)
 *  - with no internet, captain screens open Offline Orders, every other POS page Offline Billing
 *  - weak internet (Wi-Fi on, nothing answers) counts as no internet after a short wait
 *  - everything else (data, logins, other screens) still goes to the server as normal */
const CACHE = 'itf-offline-v4';
const OFFLINE_PAGE = '/offline-billing';
const ORDERS_PAGE = '/offline-orders';
const KITCHEN_PAGE = '/offline-kitchen';
const PAGES = [OFFLINE_PAGE, ORDERS_PAGE, KITCHEN_PAGE];
// How long to wait for the server before opening the saved page
const WAIT_OFFLINE_PAGE = 2500;
const WAIT_OTHER_PAGE = 10000;
// Which offline screen this device uses (told by the staff screens): for the home and login pages
const HOME_KEY = '/__offline-home';
// Captain screens fall back to Offline Orders, everything else to Offline Billing
async function fallbackFor(path, cache) {
  if (path.startsWith('/waiter') || path === ORDERS_PAGE) return ORDERS_PAGE;
  if (path === KITCHEN_PAGE) return KITCHEN_PAGE;
  const kitchen = path.startsWith('/kitchen');
  if (kitchen || path === '/' || path === '/login') {
    const home = await cache.match(HOME_KEY);
    const page = home && await home.text();
    if (PAGES.includes(page)) return page;
    if (kitchen) return KITCHEN_PAGE;
  }
  return OFFLINE_PAGE;
}
const assetsOf = (html) => [...new Set(html.match(/\/_next\/static\/[^"'\\\s)]+/g) || [])];

// Save one page: its scripts and styles first, so a saved page is never missing a file
async function savePage(cache, page, res) {
  const assets = assetsOf(await res.clone().text());
  await Promise.all(assets.map(async (a) => {
    if (await cache.match(a)) return;
    const r = await fetch(a);
    if (r.status === 404) return;
    if (!r.ok) throw new Error(`${r.status} ${a}`);
    await cache.put(a, r);
  }));
  await cache.put(page, res);
}
const ICONS = ['/favicon.ico', '/icon-192.png', '/icon-512.png', '/apple-touch-icon.png'];

// Save the offline pages and every script / style they load
async function precache() {
  const cache = await caches.open(CACHE);
  let saved = 0;
  for (const page of PAGES) {
    try {
      const res = await fetch(page, { credentials: 'include', cache: 'no-store' });
      if (!res.ok || res.redirected) continue;
      await savePage(cache, page, res);
      saved += 1;
    } catch { /* keep the older saved page, try next time */ }
  }
  if (saved < PAGES.length) return false;
  await Promise.all(ICONS.map(async (a) => {
    if (await cache.match(a)) return;
    try { const r = await fetch(a); if (r.ok) await cache.put(a, r); } catch { /* try next time */ }
  }));
  // Drop files of older versions of the app
  const keep = new Set();
  for (const page of PAGES) assetsOf(await (await cache.match(page)).text()).forEach(a => keep.add(a));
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
  if (PAGES.includes(e.data?.offlineHome)) {
    e.waitUntil(caches.open(CACHE).then(c => c.put(HOME_KEY, new Response(e.data.offlineHome))));
  }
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

  // Opening a page: the server when online; with no (or very weak) internet, the saved offline page
  if (req.mode === 'navigate') {
    e.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const offlinePage = PAGES.includes(url.pathname);
      const server = fetch(req).then((r) => {
        if (offlinePage && r.ok && !r.redirected) savePage(cache, url.pathname, r.clone()).catch(() => {});
        return r;
      });
      let timer;
      try {
        return await Promise.race([server, new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('slow')), offlinePage ? WAIT_OFFLINE_PAGE : WAIT_OTHER_PAGE);
        })]);
      } catch (err) {
        const want = await fallbackFor(url.pathname, cache);
        const page = (await cache.match(want)) ? want : PAGES.find(p => p !== want);
        const saved = await cache.match(page);
        if (!saved) {
          // Nothing saved yet, but the server may only be slow: keep waiting for it
          if (err.message === 'slow') { try { return await server; } catch { /* no internet */ } }
          return new Response(
            '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>No internet</title>'
            + '<body style="font-family:sans-serif;padding:24px"><h2>No internet</h2><p>The offline screen is not ready on this device yet. '
            + 'Open the POS once while the internet works.</p></body>',
            { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
        }
        server.catch(() => {});
        return url.pathname === page ? saved : Response.redirect(page, 302);
      } finally {
        clearTimeout(timer);
      }
    })());
    return;
  }

  if (ICONS.includes(url.pathname)) {
    e.respondWith(caches.open(CACHE).then(async (cache) => (await cache.match(req)) || fetch(req)));
  }
});
