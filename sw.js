// The Bunker moved to brainblox.world/bunker. This worker replaces the old app's one: it deletes the stored files,
// removes itself and reloads open windows, so they load the move page from the network.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) await caches.delete(k)
  await self.registration.unregister()
  for (const c of await self.clients.matchAll({ type: 'window' })) c.navigate(c.url)
})()))
