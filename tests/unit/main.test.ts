import { afterEach, beforeEach, expect, it, vi } from 'vitest';

vi.mock('../../src/styles/index.css', () => ({}));
// A throwing factory simulates an error during module evaluation (screen mounts, input listeners).
vi.mock('../../src/app/bootstrap', () => { throw new Error('mount kaputt'); });

interface FakeEl { id: string; textContent: string; role?: string; style: Record<string, string>; children: FakeEl[]; setAttribute(k: string, v: string): void; append(...c: FakeEl[]): void }
const shown: FakeEl[] = [];

beforeEach(() => {
  shown.length = 0;
  vi.stubGlobal('location', { pathname: '/' });
  vi.stubGlobal('navigator', { language: 'de-DE' });
  vi.stubGlobal('document', {
    createElement: () => { const el: FakeEl = { id: '', textContent: '', style: {}, children: [], setAttribute(k, v) { if (k === 'role') this.role = v; }, append(...c) { this.children.push(...c); } }; return el; },
    getElementById: () => null,
    body: { append: (el: FakeEl) => shown.push(el) },
  });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('main.ts reports a throw while loading the bootstrap module in the error overlay', async () => {
  const err = vi.spyOn(console, 'error').mockImplementation(() => {});
  await import('../../src/main');
  await new Promise(r => setTimeout(r, 0));
  expect(err).toHaveBeenCalledOnce();
  expect(shown).toHaveLength(1);
  expect(shown[0].id).toBe('boot-error');
  // Vitest wraps the factory's throw; the original message is in cause.
  const logged = err.mock.calls[0][1] as Error;
  expect(String((logged.cause as Error | undefined)?.message ?? logged.message)).toContain('mount kaputt');
});
