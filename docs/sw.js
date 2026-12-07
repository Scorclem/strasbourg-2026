// Garde une copie du site pour l'ouvrir même avec une mauvaise connexion.
// Toujours le réseau d'abord ; la copie ne sert que si le réseau ne répond pas.
const C = 'sxb-v1';
self.addEventListener('install', (e) => { self.skipWaiting(); e.waitUntil(caches.open(C).then((c) => c.addAll(['./', 'trafic.json']).catch(() => {}))); });
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  const r = e.request;
  if (r.method !== 'GET') return;
  const u = new URL(r.url);
  const same = u.origin === location.origin;
  const font = /fonts\.(googleapis|gstatic)\.com$/.test(u.hostname) || u.hostname === 'cdn.jsdelivr.net';
  if (!same && !font) return; // Supabase, Google Maps… : jamais en cache
  const key = same && u.pathname.endsWith('trafic.json') ? new Request(u.origin + u.pathname) : r;
  e.respondWith(
    fetch(r).then((res) => {
      if (res.ok || res.type === 'opaque') { const cp = res.clone(); caches.open(C).then((c) => c.put(key, cp)); }
      return res;
    }).catch(() => caches.match(key, { ignoreSearch: true }).then((m) => m || Response.error()))
  );
});
