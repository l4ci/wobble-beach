import { beforeEach, describe, expect, it, vi } from 'vitest';

// A fresh module per test: the shared setup file has already loaded both tables into the default instance.
const fresh = async () => { vi.resetModules(); return import('../../../src/i18n'); };
beforeEach(() => vi.resetModules());

const KEY = 'menu.main.play' as never;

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
    const first = i18n.loadStartTexts('en');
    expect(i18n.loadStartTexts('en')).toBe(first);   // one request per file; `loadLang` waits for the same one
    await i18n.loadLang('en');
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
    vi.doMock('../../../src/i18n/lang/en/start', () => { throw new Error('offline'); });
    const { createSetLanguage } = await import('../../../src/app/language');
    const session = { lang: null as null | 'de' | 'en' };
    const saveSettings = vi.fn(async () => undefined);
    const onAccepted = vi.fn();
    await createSetLanguage({ session, saveSettings, onAccepted })('en');
    expect(session.lang).toBeNull();
    expect(saveSettings).not.toHaveBeenCalled();
    expect(onAccepted).not.toHaveBeenCalled();
    expect(i18n.getLang()).toBe('de');
    vi.doUnmock('../../../src/i18n/lang/en/start');
  });
});

describe('fallback tables on a miss (#2090)', () => {
  const PL = '../../../src/i18n/lang/pl/start';
  const shortPl = () => vi.doMock(PL, async () => {
    const { plStart } = await vi.importActual<{ plStart: Record<string, unknown> }>(PL);
    const rest = { ...plStart };
    delete rest[KEY];
    return { plStart: rest };
  });

  it('resolves a key the chosen table lacks through en once it arrives, and redraws', async () => {
    shortPl();
    try {
      const i18n = await fresh();
      await i18n.loadLang('pl');
      i18n.setLang('pl');
      expect(i18n.isLoaded('en')).toBe(false);
      const redraw = vi.fn();
      i18n.onLangChange(redraw);
      expect(i18n.t(KEY)).toBe(KEY);
      await vi.waitFor(() => expect(i18n.t(KEY)).toMatch(/^PLAY$/));
      expect(redraw).toHaveBeenCalledWith('pl');
    } finally { vi.doUnmock(PL); }
  });

  it('stays quiet and shows the key when the fallback fetch fails', async () => {
    shortPl();
    vi.doMock('../../../src/i18n/lang/en/start', () => { throw new Error('fallback offline'); });
    vi.doMock('../../../src/i18n/lang/de/start', () => { throw new Error('fallback offline'); });
    try {
      const i18n = await fresh();
      await i18n.loadLang('pl');
      i18n.setLang('pl');
      await i18n.loadLateTexts();
      const redraw = vi.fn();
      i18n.onLangChange(redraw);
      expect(i18n.t(KEY)).toBe(KEY);
      await new Promise(resolve => setTimeout(resolve, 0));
      expect(i18n.t(KEY)).toBe(KEY);
      expect(redraw).not.toHaveBeenCalled();
    } finally { vi.doUnmock(PL); vi.doUnmock('../../../src/i18n/lang/en/start'); vi.doUnmock('../../../src/i18n/lang/de/start'); }
  });

  it('fetches no fallback while the chosen table itself is missing', async () => {
    const i18n = await fresh();
    expect(i18n.t(KEY)).toBe(KEY);
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(i18n.isLoaded('en')).toBe(false);
    expect(i18n.isLoaded('de')).toBe(false);
  });
});

it.each(['de', 'en', 'es', 'it', 'pl', 'fr', 'tr', 'da'] as const)('starts %s with its own table only', async lang => {
  const i18n = await fresh();
  const { applyLanguage } = await import('../../../src/app/language');
  await applyLanguage(lang, [], null);
  expect(i18n.getLang()).toBe(lang);
  expect(i18n.LANGS.filter(code => i18n.isLoaded(code))).toEqual([lang]);
  expect(i18n.t(KEY)).not.toBe(KEY);
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(i18n.LANGS.filter(code => i18n.isLoaded(code))).toEqual([lang]);
});

describe('a table fetch that fails (#2150)', () => {
  const EN = '../../../src/i18n/lang/en/start';
  /** The en chunk fails `failures` times, then loads; returns the fetch count. */
  const flakyEn = (failures: number) => {
    const fetches = { count: 0 };
    vi.doMock(EN, async () => {
      if (++fetches.count <= failures) throw new Error('chunk aborted');
      return vi.importActual(EN);
    });
    return fetches;
  };

  it('is retried once, so one dropped request still starts the game', async () => {
    const fetches = flakyEn(1);
    try {
      const i18n = await fresh();
      await i18n.loadLang('en').catch(() => undefined);
      expect(i18n.isLoaded('en')).toBe(true);
      expect(fetches.count).toBe(2);
    } finally { vi.doUnmock(EN); }
  });

  it('is retried only once per language and page; a later call still tries once more', async () => {
    const fetches = flakyEn(3);
    try {
      const i18n = await fresh();
      await expect(i18n.loadLang('en')).rejects.toThrow();
      expect(fetches.count).toBe(2);
      await expect(i18n.loadLang('en')).rejects.toThrow();
      expect(fetches.count).toBe(3);
      await i18n.loadLang('en');
      expect(fetches.count).toBe(4);
      expect(i18n.isLoaded('en')).toBe(true);
    } finally { vi.doUnmock(EN); }
  });
});
