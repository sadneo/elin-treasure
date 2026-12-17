// Offline cache. Page: network-first (fresh deploys win); everything else: stale-while-revalidate.
const CACHE = 'elin-treasure-v1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(
    caches.open(CACHE).then(async cache => {
      const cached = await cache.match(req);
      const net = fetch(req).then(res => {
        if (res.ok) cache.put(req, res.clone());
        return res;
      });
      if (req.mode === 'navigate') return net.catch(() => cached || Response.error());
      if (cached) {
        net.catch(() => {});
        return cached;
      }
      return net;
    }),
  );
});
