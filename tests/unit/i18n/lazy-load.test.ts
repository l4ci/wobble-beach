import { beforeEach, describe, expect, it, vi } from 'vitest';

// A fresh module per test: the shared setup file has already loaded both tables into the default instance.
const fresh = async () => { vi.resetModules(); return import('../../../src/i18n'); };
beforeEach(() => vi.resetModules());

const KEY = 'screens.credits.tribute' as never;

describe('lazy language tables', () => {
  it('shows keys and refuses setLang until the table is loaded', async () => {
    const i18n = await fresh();
    expect(i18n.isLoaded('de')).toBe(false);
    expect(i18n.t(KEY)).toBe(KEY);
    expect(() => i18n.setLang('en')).toThrow(/not loaded/);
    expect(i18n.getLang()).toBe('de');
  });

  it('loads one table at a time and only once', async () => {
    const i18n = await fresh();
    const first = i18n.loadLang('en');
    expect(i18n.loadLang('en')).toBe(first);
    await first;
    expect(i18n.isLoaded('en')).toBe(true);
    expect(i18n.isLoaded('de')).toBe(false);
    i18n.setLang('en');
    expect(i18n.getLang()).toBe('en');
    expect(i18n.t(KEY)).not.toBe(KEY);
  });
});

describe('createSetLanguage with a table that cannot load', () => {
  it('keeps the old language, saves nothing and stays quiet', async () => {
    const i18n = await fresh();
    await i18n.loadLang('de');
    i18n.setLang('de');
    vi.doMock('../../../src/i18n/lang/en', () => { throw new Error('offline'); });
    const { createSetLanguage } = await import('../../../src/app/language');
    const session = { lang: null as null | 'de' | 'en' };
    const saveSettings = vi.fn(async () => undefined);
    const onAccepted = vi.fn();
    await createSetLanguage({ session, saveSettings, onAccepted })('en');
    expect(session.lang).toBeNull();
    expect(saveSettings).not.toHaveBeenCalled();
    expect(onAccepted).not.toHaveBeenCalled();
    expect(i18n.getLang()).toBe('de');
    vi.doUnmock('../../../src/i18n/lang/en');
  });
});

describe('fallback table availability', () => {
  it('keeps a usable chosen catalogue when an optional fallback fetch fails', async () => {
    vi.doMock('../../../src/i18n/lang/de', () => { throw new Error('fallback offline'); });
    try {
      const i18n = await fresh();
      const result = await i18n.loadLangWithFallback('en').then(() => 'ready', () => 'failed');
      expect(result).toBe('ready');
      i18n.setLang('en');
      expect(i18n.t(KEY)).not.toBe(KEY);
    } finally { vi.doUnmock('../../../src/i18n/lang/de'); }
  });
});

it.each(['de', 'en'] as const)('preserves the one-catalogue startup for complete %s', async lang => {
  const i18n = await fresh();
  await i18n.loadLangWithFallback(lang);
  expect(i18n.isLoaded(lang)).toBe(true);
  expect(i18n.isLoaded(lang === 'de' ? 'en' : 'de')).toBe(false);
});
