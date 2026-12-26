// Service worker for the Brainblox Bunker app. Built by tools/build-bunker-app.mjs in anontzi/brainblox.
// It stores every file of the app on install and serves them from the device, so the app works with the internet off.
// Network calls (Solana Edgenet RPC, the swap relayer) are never cached: they go straight to the network.
const CACHE = 'bunker-5322fe4b1c14'
const FILES = ["./","index.html","manifest.webmanifest","bunker-page.js","order-assistant.js","q404.js","q404.bin","teach.js","assets.js","edgenet.js","auth.js","phrase.js","rewards.js","vault.js","vendor/pq.js","vendor/qr.js","vendor/bip39-english.js","vendor/openrelay.js","vendor/fonts/jersey-10-latin-400-normal.woff2","vendor/fonts/inter-latin-400-normal.woff2","vendor/fonts/inter-latin-600-normal.woff2","vendor/fonts/caveat-latin-700-normal.woff2","vendor/fonts/jetbrains-mono-latin-400-normal.woff2","logo.svg","favicon.svg","favicon-32.png","apple-touch-icon.png","icon-192.png","icon-512.png"]
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())))
self.addEventListener('activate', e => e.waitUntil(caches.keys()
  .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())))
// The page asks before it tells the player to go offline: is every file of the app stored on this device yet?
self.addEventListener('message', e => {
  if (e.data !== 'ready?') return
  e.waitUntil(caches.open(CACHE).then(c => Promise.all(FILES.map(f => c.match(f, { ignoreSearch: true }))))
    .then(r => e.ports[0]?.postMessage({ have: r.filter(Boolean).length, total: FILES.length })))
})
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url)
  if (e.request.method !== 'GET' || url.origin !== location.origin) return
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(hit => hit || fetch(e.request)))
})
