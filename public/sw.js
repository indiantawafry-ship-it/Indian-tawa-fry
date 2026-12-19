/* Indian Tawa Fry POS: lets Offline Billing open on the manager PC with no internet.
 *  - keeps a copy of the Offline Billing page and the files it needs (saved while online)
 *  - with no internet, any POS page opens Offline Billing instead
 *  - everything else (data, logins, other screens) still goes to the server as normal */
const CACHE = 'itf-offline-v1';
const OFFLINE_PAGE = '/admin/offline-billing';
const ICONS = ['/favicon.ico', '/icon-192.png', '/icon-512.png', '/apple-touch-icon.png'];

// Save the Offline Billing page and every script / style it loads
async function precache() {
  const cache = await caches.open(CACHE);
  const res = await fetch(OFFLINE_PAGE, { credentials: 'include', cache: 'no-store' });
  if (!res.ok || res.redirected) return false; // not logged in as admin / manager yet
  const html = await res.clone().text();
  await cache.put(OFFLINE_PAGE, res);
  const assets = [...new Set(html.match(/\/_next\/static\/[^"'\\\s)]+/g) || [])];
  await Promise.all([...assets, ...ICONS].map(async (a) => {
    if (await cache.match(a)) return;
    try { const r = await fetch(a); if (r.ok) await cache.put(a, r); } catch { /* try next time */ }
  }));
  // Drop files of older versions of the app
  const keep = new Set([OFFLINE_PAGE, ...assets, ...ICONS]);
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
        if (url.pathname === OFFLINE_PAGE && r.ok && !r.redirected) (await caches.open(CACHE)).put(OFFLINE_PAGE, r.clone());
        return r;
      } catch {
        const saved = await (await caches.open(CACHE)).match(OFFLINE_PAGE);
        if (!saved) {
          return new Response(
            '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>No internet</title>'
            + '<body style="font-family:sans-serif;padding:24px"><h2>No internet</h2><p>Offline Billing is not ready on this PC yet. '
            + 'Open it once while the internet works.</p></body>',
            { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
        }
        return url.pathname === OFFLINE_PAGE ? saved : Response.redirect(OFFLINE_PAGE, 302);
      }
    })());
    return;
  }

  if (ICONS.includes(url.pathname)) {
    e.respondWith(caches.open(CACHE).then(async (cache) => (await cache.match(req)) || fetch(req)));
  }
});
