import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { registerServiceWorker, type ServiceWorkerPage } from '../../../src/app/service-worker';

function fakePage(over: Partial<ServiceWorkerPage> = {}) {
  const register = vi.fn().mockResolvedValue({});
  const queued: (() => void)[] = [];
  const page: ServiceWorkerPage = {
    dev: false, testBuild: false, search: '', manifest: 'https://example.test/manifest.webmanifest',
    container: () => ({ register }), later: run => queued.push(run), ...over,
  };
  return { page, register, run: () => queued.splice(0).forEach(task => task()) };
}

describe('registerServiceWorker', () => {
  it('registers the worker beside the manifest, only when the page is idle', () => {
    const { page, register, run } = fakePage();
    registerServiceWorker(page);
    expect(register).not.toHaveBeenCalled();
    run();
    expect(register).toHaveBeenCalledWith(new URL('https://example.test/sw.js'));
  });

  it.each([
    ['the dev server', { dev: true }],
    ['a test build', { testBuild: true }],
    ['a page without a manifest link', { manifest: undefined }],
  ])('does nothing in %s', (_, over) => {
    const { page, register, run } = fakePage(over);
    registerServiceWorker(page);
    run();
    expect(register).not.toHaveBeenCalled();
  });

  it('registers in a test build that asks for it', () => {
    const { page, register, run } = fakePage({ testBuild: true, search: '?wbdebug=1&wbsw=1' });
    registerServiceWorker(page);
    run();
    expect(register).toHaveBeenCalledOnce();
  });

  it('stays silent without support, on a refusal and on a throwing container', async () => {
    const refused = vi.fn().mockRejectedValue(new Error('refused'));
    for (const container of [() => undefined, () => ({ register: refused }), () => { throw new Error('SecurityError'); }]) {
      const { page, run } = fakePage({ container });
      registerServiceWorker(page);
      expect(run).not.toThrow();
    }
    await Promise.resolve();   // an unhandled rejection would fail the run
    expect(refused).toHaveBeenCalledOnce();
  });
});

describe('public/sw.js', () => {
  it('takes over at once, handles messages and keeps no files', () => {
    const source = readFileSync('public/sw.js', 'utf8');
    const listeners = new Map<string, (event: { waitUntil(p: unknown): void }) => void>();
    const self = {
      addEventListener: (type: string, run: (event: { waitUntil(p: unknown): void }) => void) => listeners.set(type, run),
      skipWaiting: vi.fn(), clients: { claim: vi.fn() },
    };
    new Function('self', source)(self);
    expect([...listeners.keys()]).toEqual(['install', 'activate', 'push', 'notificationclick']);   // no fetch handler: nothing old can be served
    listeners.get('install')!({ waitUntil: () => {} });
    listeners.get('activate')!({ waitUntil: () => {} });
    expect(self.skipWaiting).toHaveBeenCalledOnce();
    expect(self.clients.claim).toHaveBeenCalledOnce();
    expect(source.replace(/\/\/.*$/gm, '')).not.toMatch(/caches|fetch|importScripts/);
  });
});

describe('3210 the address the worker is registered from', () => {
  it('is the one of the start, also after the language entered the address', async () => {
    const link = { href: 'https://example.test/manifest.webmanifest' };
    vi.stubGlobal('document', { querySelector: () => link });
    vi.stubGlobal('location', { search: '' });
    vi.stubGlobal('__WB_DEBUG_HOOK__', false);
    vi.stubEnv('DEV', false);
    const register = vi.fn(async (_url: URL) => {});
    vi.stubGlobal('navigator', { serviceWorker: { register } });
    vi.stubGlobal('requestIdleCallback', (run: () => void) => { run(); });
    vi.resetModules();
    const fresh = await import('../../../src/app/service-worker');
    link.href = 'https://example.test/en/manifest.webmanifest';
    fresh.registerServiceWorker();
    expect(String(register.mock.calls[0]?.[0])).toBe('https://example.test/sw.js');
    vi.unstubAllEnvs(); vi.unstubAllGlobals();
  });
});
