// Cache only the listed static assets. API responses and runtime configuration use the network.
const CACHE_NAME = 'sp-static-v3';
const STATIC_ASSETS = [
  '/nocturne_rain_backdrop_1798565172560.jpg',
  '/sp_hero_tower_bg_1798567286624.jpg',
  '/sp_desk_hands_fg_1798567286317.jpg',
  '/sp_optics_structure_fg_1798567286738.jpg',
  '/sp_architect_atrium_bg_1798567286680.jpg',
  '/sp_vault_horizon_fg_1798567288121.jpg',
  '/icon-192.png',
  '/icon-512.png',
  '/manifest.json',
];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.all(STATIC_ASSETS.map((url) => cache.add(url).catch(() => null)))
    )
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || !STATIC_ASSETS.includes(url.pathname)) return;
  event.respondWith(
    caches.match(req).then((cached) =>
      cached ||
      fetch(req).then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
        }
        return res;
      })
    )
  );
});
