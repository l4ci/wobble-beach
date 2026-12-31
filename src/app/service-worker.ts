/** Registers `public/sw.js` (#3209), which has no fetch handler and no cache; nothing in the game depends on it. */

export interface ServiceWorkerPage {
  dev: boolean;
  /** A build for the test suites registers only when the address asks with `?wbsw=1`. */
  testBuild: boolean;
  search: string;
  /** Address of the manifest link: the worker lies beside it, also under a language path or a sub-path. */
  manifest: string | undefined;
  /** `navigator.serviceWorker`; absent in an old browser and outside a secure context. */
  container(): Pick<ServiceWorkerContainer, 'register'> | undefined;
  later(run: () => void): void;
}

const manifestHref = (): string | undefined => globalThis.document?.querySelector<HTMLLinkElement>('link[rel="manifest"]')?.href;
/**
 * Read while the script loads: the link is relative in a built page, and the navigation later puts the language into the
 * address (`/en/`), where there is no `sw.js`.
 */
const MANIFEST_AT_LOAD = manifestHref();

const page = (): ServiceWorkerPage => ({
  dev: import.meta.env.DEV,
  testBuild: __WB_DEBUG_HOOK__,
  search: location.search,
  manifest: MANIFEST_AT_LOAD,
  container: () => navigator.serviceWorker,
  later: run => { (globalThis.requestIdleCallback ?? ((later: () => void) => setTimeout(later, 1)))(run); },
});

export function registerServiceWorker(d: ServiceWorkerPage = page()): void {
  if (d.dev || (d.testBuild && !new URLSearchParams(d.search).has('wbsw'))) return;
  const { manifest } = d;
  if (!manifest) return;
  d.later(() => {
    // A refusal (private window, blocked storage) changes nothing for the player, so it stays silent.
    try { void d.container()?.register(new URL('sw.js', manifest)).catch(() => {}); } catch { /* reading the container can throw */ }
  });
}
