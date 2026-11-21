import { afterEach, expect, it, vi } from 'vitest';

// host.ts is the browser composition root. Importing it must not touch the document or build state:
// bootstrap calls createHost() inside the error boundary, and tests build their own state.
afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

it('importing host creates no state and registers no document listener', async () => {
  const addEventListener = vi.fn();
  const store = new Map<string, string>();
  // Any canvas call answers with a callable stand-in, so the old import-time render assets could be built.
  const anything: object = new Proxy(function () {}, { get: (_t, k) => k === Symbol.toPrimitive ? () => 0 : anything, apply: () => anything, set: () => true });
  vi.stubGlobal('document', { addEventListener, hidden: false, getElementById: () => null, createElement: () => anything });
  vi.stubGlobal('navigator', { languages: ['en-US'], language: 'en-US' });
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k), key: () => null, length: 0 });
  const host: Record<string, unknown> = await import('../../../src/app/host');
  expect(addEventListener).not.toHaveBeenCalled();
  expect(Object.keys(host).sort()).toEqual(['createHost']);
});
