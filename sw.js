/* Tablée — le service worker : il garde une copie du site pour qu'il s'ouvre vite,
 * et même sans réseau (la liste des restos comprise). Les fonds de carte ne sont
 * jamais gardés : ils viennent d'autres serveurs, qui ne le permettent pas.
 *
 * Le site et les données : réseau d'abord (on a toujours la dernière version),
 * copie si pas de réseau. Leaflet, polices et images : copie d'abord. */
const CACHE = 'tablee-v1';
const SHELL = [
  './', 'index.html', 'css/style.css', 'css/fonts.css', 'js/app.js', 'js/cuisines.js', 'js/hours.js',
  'lib/leaflet/leaflet.js', 'lib/leaflet/leaflet.css', 'img/icon.svg', 'img/icon-192.png', 'manifest.webmanifest',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('tablee-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return; // cartes, photos, IA, votes : pas touche
  const firstCache = /\/(lib|fonts|img)\//.test(url.pathname);
  e.respondWith(firstCache ? fromCache(req) : fromNetwork(req));
});

async function fromNetwork(req) {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch(req);
    if (res.ok) cache.put(req, res.clone());
    return res;
  } catch (err) {
    const hit = await cache.match(req, { ignoreSearch: true }) || (req.mode === 'navigate' && await cache.match('index.html'));
    if (hit) return hit;
    throw err;
  }
}
async function fromCache(req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) cache.put(req, res.clone());
  return res;
}
