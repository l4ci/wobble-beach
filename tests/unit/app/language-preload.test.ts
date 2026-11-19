import { afterEach, expect, it, vi } from 'vitest';

const { preload } = vi.hoisted(() => ({ preload: vi.fn(async () => {}) }));
vi.mock('../../../src/i18n', async () => ({ ...await vi.importActual('../../../src/i18n'), loadLang: preload }));
vi.mock('../../../src/app/bootstrap', () => ({ boot: vi.fn() }));
vi.mock('../../../src/app/wiring', () => ({ wire: vi.fn() }));
vi.mock('../../../src/app/boot-error', () => ({ reportBootFailure: vi.fn() }));

afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); preload.mockClear(); });

it('preloads the first public browser preference that boot will select', async () => {
  vi.stubGlobal('document', { getElementById: () => null });
  vi.stubGlobal('navigator', { language: 'sv', languages: ['sv', 'nl', 'de'] });
  vi.stubGlobal('location', { pathname: '/' });
  await import('../../../src/main');
  expect(preload.mock.calls).toEqual([['de']]);
});
