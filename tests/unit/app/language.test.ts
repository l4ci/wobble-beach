import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyDocumentLanguage, createSetLanguage, installLanguageEffects, languageFromPath, languagePath, resolveLang } from '../../../src/app/language';
import { getLang, setLang } from '../../../src/i18n';

afterEach(() => setLang('de'));

function fakeDoc() {
  const metas = new Map<string, { content: string; setAttribute(k: string, v: string): void }>();
  const meta = (sel: string) => { if (!metas.has(sel)) metas.set(sel, { content: '', setAttribute(_k, v) { this.content = v; } }); return metas.get(sel)!; };
  const doc = { documentElement: { lang: '' }, title: '', querySelector: (sel: string) => meta(sel), querySelectorAll: () => [] } as unknown as Document;
  return { doc, metas };
}

describe('resolveLang', () => {
  it('prefers an explicit URL language over the saved choice for this visit', () => {
    expect(resolveLang('de', 'de-DE', 'en')).toBe('en');
    expect(resolveLang('en', 'en-US', 'de')).toBe('de');
  });

  it('prefers the saved choice, else detects the browser language, else English', () => {
    expect(resolveLang('de', 'en-US')).toBe('de');
    expect(resolveLang(null, 'de-DE')).toBe('de');
    expect(resolveLang(null, 'en-GB')).toBe('en');
    expect(resolveLang(null, 'pl-PL')).toBe('pl');
    expect(resolveLang(null, 'es-MX')).toBe('es');
    expect(resolveLang(null, 'sv-SE')).toBe('en');
    expect(resolveLang(null, undefined)).toBe('en');
  });
});

describe('applyDocumentLanguage', () => {
  it('sets html lang, title and the description/og/twitter metas from the active language', () => {
    const { doc, metas } = fakeDoc();
    setLang('en');
    applyDocumentLanguage(doc, '/en/');
    expect(doc.documentElement.lang).toBe('en');
    expect(doc.title).toContain('Beach Volleyball');
    expect(metas.get('meta[name="description"]')!.content).toContain('beach volleyball');
    expect(metas.get('meta[property="og:locale"]')!.content).toBe('en_US');
    expect(metas.get('meta[property="og:image:alt"]')!.content).toContain('volleyball net');
    expect(metas.get('meta[property="og:url"]')!.content).toBe('https://wobble-beach.gg/en/');
    expect(metas.get('link[rel="canonical"]')!.content).toBe('https://wobble-beach.gg/en/');
    expect(metas.get('link[rel="alternate"][hreflang="de"]')!.content).toBe('https://wobble-beach.gg/de/');
    expect(metas.get('link[rel="alternate"][hreflang="en"]')!.content).toBe('https://wobble-beach.gg/en/');
    expect(metas.get('link[rel="alternate"][hreflang="x-default"]')!.content).toBe('https://wobble-beach.gg/');
    setLang('de');
    applyDocumentLanguage(doc, '/en/');
    expect(doc.documentElement.lang).toBe('de');
    expect(doc.title).toContain('Beach-Volleyball');
    expect(metas.get('meta[property="og:locale"]')!.content).toBe('de_DE');
    expect(metas.get('link[rel="canonical"]')!.content).toBe('https://wobble-beach.gg/de/');
    expect(metas.get('meta[property="og:url"]')!.content).toBe('https://wobble-beach.gg/de/');
  });
  it('keeps the root canonical and og:url on a document entered at the root (x-default), in any language', () => {
    for (const [entry, lang] of [['/', 'en'], ['/', 'de'], ['/dist/index.html', 'en']] as const) {
      const { doc, metas } = fakeDoc();
      setLang(lang);
      applyDocumentLanguage(doc, entry);
      expect(doc.documentElement.lang, entry).toBe(lang);
      expect(metas.get('link[rel="canonical"]')!.content, entry).toBe('https://wobble-beach.gg/');
      expect(metas.get('meta[property="og:url"]')!.content, entry).toBe('https://wobble-beach.gg/');
    }
  });
  it('keeps the language URL as canonical on a document entered at a language path', () => {
    for (const entry of ['/de/', '/dist/de/', '/de/index.html']) {
      const { doc, metas } = fakeDoc();
      setLang('de');
      applyDocumentLanguage(doc, entry);
      expect(metas.get('link[rel="canonical"]')!.content, entry).toBe('https://wobble-beach.gg/de/');
      expect(metas.get('meta[property="og:url"]')!.content, entry).toBe('https://wobble-beach.gg/de/');
    }
  });
});

describe('language change', () => {
  it('publishes the language only after the queued settings write completes', async () => {
    setLang('en');
    const session = { lang: null as 'de' | 'en' | null };
    let persist!: () => void;
    const saved = new Promise<void>(resolve => { persist = resolve; });
    const change = createSetLanguage({ session, saveSettings: () => saved });
    const pending = change('de');
    expect(session.lang).toBe('de');
    expect(getLang()).toBe('en');
    persist();
    await pending;
    expect(getLang()).toBe('de');
  });

  it('ignores an older completed write after a newer language choice', async () => {
    setLang('en');
    const session = { lang: null as 'de' | 'en' | null };
    let first!: () => void;
    let second!: () => void;
    const save = vi.fn()
      .mockImplementationOnce(() => new Promise<void>(resolve => { first = resolve; }))
      .mockImplementationOnce(() => new Promise<void>(resolve => { second = resolve; }));
    const change = createSetLanguage({ session, saveSettings: save });
    const older = change('de');
    const latest = change('en');
    second();
    await latest;
    first();
    await older;
    expect(session.lang).toBe('en');
    expect(getLang()).toBe('en');
  });

  it('explicit document URL intake invalidates a queued selector save without saving the visit language', async () => {
    setLang('en');
    const session = { lang: null as 'de' | 'en' | null };
    let finish!: () => void;
    const save = vi.fn(() => new Promise<void>(resolve => { finish = resolve; }));
    const onAccepted = vi.fn();
    const change = createSetLanguage({ session, saveSettings: save, onAccepted });
    const pending = change('de');
    expect(typeof change.applyFromUrl).toBe('function');
    change.applyFromUrl('en');
    expect(getLang()).toBe('en');
    expect(session.lang).toBe('de');
    finish();
    await pending;
    expect(getLang()).toBe('en');
    expect(save).toHaveBeenCalledOnce();
    expect(onAccepted).not.toHaveBeenCalled();
  });

  it('updates the URL only after the latest accepted selector write', async () => {
    setLang('en');
    const session = { lang: null as 'de' | 'en' | null };
    let finish!: () => void;
    const onAccepted = vi.fn((lang: 'de' | 'en') => expect(getLang()).toBe(lang));
    const change = createSetLanguage({ session, saveSettings: () => new Promise<void>(resolve => { finish = resolve; }), onAccepted });
    const pending = change('de');
    expect(onAccepted).not.toHaveBeenCalled();
    finish();
    await pending;
    expect(onAccepted).toHaveBeenCalledExactlyOnceWith('de');
  });

  it('createSetLanguage stores the choice, saves and switches; the effects re-render on change', async () => {
    const { doc } = fakeDoc();
    const rerender = vi.fn();
    const off = installLanguageEffects({ rerenderVisible: rerender, doc });
    const session = { lang: null as 'de' | 'en' | null }, save = vi.fn().mockResolvedValue({ ok: true });
    await createSetLanguage({ session, saveSettings: save })('en');
    expect(session.lang).toBe('en');
    expect(save).toHaveBeenCalledOnce();
    expect(getLang()).toBe('en');
    expect(rerender).toHaveBeenCalledOnce();
    expect(doc.documentElement.lang).toBe('en');
    off();
  });
});


describe('language URL paths', () => {
  it('detects only language entry directories, including a nested deployment', () => {
    expect(languageFromPath('/de/')).toBe('de');
    expect(languageFromPath('/dist/en/')).toBe('en');
    expect(languageFromPath('/dist/index.html')).toBeNull();
    expect(languageFromPath('/de/index.html')).toBe('de');
    expect(languageFromPath('/dist/en/index.html')).toBe('en');
    expect(languageFromPath('/en/other')).toBeNull();
  });

  it('non-root entry never rewrites the path', () => {
    expect(languagePath('/', 'en')).toBe('/en/');
    expect(languagePath('/de/', 'en')).toBe('/en/');
    expect(languagePath('/dist/de/', 'en')).toBe('/dist/en/');
    expect(languagePath('/dist/index.html', 'en')).toBe('/dist/index.html');
    expect(languagePath('/de/index.html', 'en')).toBe('/de/index.html');
    expect(languagePath('/dist/', 'en')).toBe('/dist/');
  });
});

describe('createSetLanguage result (#940)', () => {
  it('resolves true for a real change, false for the language already shown', async () => {
    setLang('en');
    const change = createSetLanguage({ session: { lang: null }, saveSettings: async () => undefined });
    expect(await change('en')).toBe(false);
    expect(await change('de')).toBe(true);
    expect(getLang()).toBe('de');
  });
  it('resolves false for a superseded choice', async () => {
    setLang('en');
    let first!: () => void;
    const save = vi.fn().mockImplementationOnce(() => new Promise<void>(r => { first = r; })).mockResolvedValue(undefined);
    const change = createSetLanguage({ session: { lang: null }, saveSettings: save });
    const older = change('de'); const latest = change('en');
    await latest; first();
    expect(await older).toBe(false);
  });
});
