// Service worker of Wobble Beach (#3209). It exists so that messages can be added later.
// No fetch handler and no cache, on purpose: every file comes from the network as without a worker,
// so an old version of the game can never be served.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
