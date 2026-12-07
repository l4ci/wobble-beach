import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { reportBootFailure } from '../../../src/app/boot-error';

interface FakeEl { id: string; textContent: string; role?: string; style: Record<string, string>; setAttribute(k: string, v: string): void }
const shown: FakeEl[] = [];

beforeEach(() => {
  shown.length = 0;
  vi.stubGlobal('document', {
    getElementById: () => null,
    createElement: () => { const el: FakeEl = { id: '', textContent: '', style: {}, setAttribute(k, v) { if (k === 'role') this.role = v; } }; return el; },
    body: { append: (el: FakeEl) => shown.push(el) },
  });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('reportBootFailure', () => {
  it('logs once and shows exactly one alert overlay with the error message', () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    reportBootFailure(new Error('mount kaputt'));
    expect(err).toHaveBeenCalledOnce();
    expect(shown).toHaveLength(1);
    expect(shown[0].id).toBe('boot-error');
    expect(shown[0].role).toBe('alert');
    expect(shown[0].textContent).toContain('mount kaputt');
  });

  it('stays silent once the page is being left: a navigation cancels the boot imports (#2091, WebKit)', async () => {
    const listeners = new Map<string, () => void>();
    vi.stubGlobal('addEventListener', (type: string, listener: () => void) => { listeners.set(type, listener); });
    vi.resetModules();
    const { reportBootFailure: report } = await import('../../../src/app/boot-error');
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    listeners.get('beforeunload')?.();
    report(new TypeError('Importing a module script failed.'));
    expect(err).not.toHaveBeenCalled();
    expect(shown).toHaveLength(0);
    listeners.get('pageshow')?.();   // restored from the back/forward cache: a later failure shows again
    report(new Error('mount kaputt'));
    expect(err).toHaveBeenCalledOnce();
    expect(shown).toHaveLength(1);
  });
});
