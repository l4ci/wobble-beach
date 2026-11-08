import type { FixtureEvent } from './types';

/** Install before importing a production factory. Module/style/font loads remain browser resources. */
export function isolateFixture(emit: (event: FixtureEvent) => void): void {
  const deny = (name: string): never => {
    emit({ name: 'denied', value: name });
    throw new Error(`UI library denied side effect: ${name}`);
  };
  for (const name of ['localStorage', 'sessionStorage', 'indexedDB', 'caches'] as const) {
    Object.defineProperty(window, name, { configurable: false, get: () => deny(name) });
  }
  for (const name of ['WebSocket', 'XMLHttpRequest', 'RTCPeerConnection', 'BroadcastChannel', 'EventSource', 'Worker', 'SharedWorker'] as const) {
    Object.defineProperty(window, name, { configurable: false, value: class { constructor() { deny(name); } } });
  }
  Object.defineProperty(window, 'fetch', { configurable: false, value: () => Promise.reject(new Error('UI library denied side effect: fetch')) });
  Object.defineProperty(navigator, 'sendBeacon', { configurable: false, value: () => deny('sendBeacon') });
  Object.defineProperty(navigator, 'serviceWorker', { configurable: false, get: () => deny('serviceWorker') });
  Object.defineProperty(navigator, 'clipboard', { configurable: false, value: {
    write: () => deny('clipboard.write'), writeText: () => deny('clipboard.writeText'),
    read: () => deny('clipboard.read'), readText: () => deny('clipboard.readText'),
  } });
  Object.defineProperty(document, 'cookie', { configurable: false, get: () => deny('cookie'), set: () => deny('cookie') });
  const originalClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (this.hasAttribute('download')) deny('download');
    if (this.origin !== location.origin) deny('external navigation');
    originalClick.call(this);
  };
  document.addEventListener('click', event => {
    const anchor = event.target instanceof Element ? event.target.closest('a') : null;
    if (anchor && (anchor.hasAttribute('download') || anchor.origin !== location.origin)) {
      event.preventDefault(); deny('navigation/download');
    }
  }, true);
  Object.defineProperty(window, 'open', { configurable: false, value: () => deny('window.open') });
}
