import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { reportBootFailure } from '../../../src/app/boot-error';

interface FakeEl { tag: string; id: string; type?: string; textContent: string; role?: string; style: Record<string, string>; children: FakeEl[]; onclick?: () => void; setAttribute(k: string, v: string): void; append(...c: FakeEl[]): void }
const shown: FakeEl[] = [];
const text = (el: FakeEl): string => el.textContent + el.children.map(text).join(' ');

beforeEach(() => {
  shown.length = 0;
  vi.stubGlobal('document', {
    getElementById: () => null,
    createElement: (tag: string) => {
      const el: FakeEl = { tag, id: '', textContent: '', style: {}, children: [], setAttribute(k, v) { if (k === 'role') this.role = v; }, append(...c) { this.children.push(...c); } };
      return el;
    },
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
    expect(text(shown[0])).toContain('mount kaputt');
  });

  it('offers a reload button that reloads the page', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const reload = vi.fn();
    vi.stubGlobal('location', { reload });
    reportBootFailure(new Error('mount kaputt'));
    const button = shown[0].children.find(c => c.tag === 'button');
    expect(button?.textContent).toBeTruthy();
    button?.onclick?.();
    expect(reload).toHaveBeenCalledOnce();
  });

  it('shows readable English, never the raw key, when no language table has loaded (#2150)', async () => {
    vi.resetModules();
    vi.doMock('../../../src/i18n', () => ({ t: (key: string) => key }));   // the real t() returns the key when its table is missing
    const { reportBootFailure: report } = await import('../../../src/app/boot-error');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    report(new TypeError('Failed to fetch dynamically imported module'));
    const shownText = text(shown[0]);
    expect(shownText).toContain('Wobble Beach could not start. Please reload the page.');
    expect(shownText).toContain('Failed to fetch dynamically imported module');
    expect(shownText).not.toMatch(/boot\.\w+/);
    expect(shown[0].children.find(c => c.tag === 'button')?.textContent).toBe('Reload');
    vi.doUnmock('../../../src/i18n');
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
