// Service worker of Wobble Beach (#3209, #3210): it shows the messages and opens what a tap asks for.
// No fetch handler and no cache, on purpose: every file comes from the network as without a worker,
// so an old version of the game can never be served.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

// The server sends a message only to a device whose game is closed. Every push shows one: iOS ends the
// subscription of a worker that stays silent.
self.addEventListener('push', event => {
  let data = null;
  try { data = event.data.json(); } catch { /* shown as the plain name below */ }
  const text = value => (typeof value === 'string' ? value : '');
  event.waitUntil(self.registration.showNotification(text(data?.title) || 'Wobble Beach', {
    body: text(data?.body),
    icon: new URL('icon-192.png', self.registration.scope).href,
    data: { url: text(data?.url) },
  }));
});

// Only these paths of the game open; the places are PUSH_PLACES of packages/shared (compared by a unit test).
const PATHS = /^\/(#push=((invite|ready|friends|goals|season|news|playtest)|tournament&room=[A-Za-z0-9_-]{1,64}))?$/;
// Pages of the site beside the game.
const OTHER_PAGES = /\/(privacy|datenschutz|imprint|impressum)(\/|$)/;

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const asked = event.notification.data?.url;
  const url = typeof asked === 'string' && PATHS.test(asked) ? asked : '/';
  const scope = self.registration.scope;
  event.waitUntil((async () => {
    const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const game = open.find(c => c.url.startsWith(scope) && !OTHER_PAGES.test(new URL(c.url).pathname));
    if (!game) return self.clients.openWindow(new URL('.' + url, scope).href);
    await game.focus();
    if (url !== '/') game.postMessage({ type: 'wb-push', url });
  })());
});
