import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyDocumentLanguage, createSetLanguage, installLanguageEffects, resolveLang } from '../../../src/app/language';
import { getLang, setLang } from '../../../src/i18n';

afterEach(() => setLang('de'));

function fakeDoc() {
  const metas = new Map<string, { content: string; setAttribute(k: string, v: string): void }>();
  const meta = (sel: string) => { if (!metas.has(sel)) metas.set(sel, { content: '', setAttribute(_k, v) { this.content = v; } }); return metas.get(sel)!; };
  const doc = { documentElement: { lang: '' }, title: '', querySelector: (sel: string) => meta(sel), querySelectorAll: () => [] } as unknown as Document;
  return { doc, metas };
}

describe('resolveLang', () => {
  it('prefers the saved choice, else detects the browser language, else English', () => {
    expect(resolveLang('de', 'en-US')).toBe('de');
    expect(resolveLang(null, 'de-DE')).toBe('de');
    expect(resolveLang(null, 'en-GB')).toBe('en');
    expect(resolveLang(null, 'pl-PL')).toBe('en');
    expect(resolveLang(null, undefined)).toBe('en');
  });
});

describe('applyDocumentLanguage', () => {
  it('sets html lang, title and the description/og/twitter metas from the active language', () => {
    const { doc, metas } = fakeDoc();
    setLang('en');
    applyDocumentLanguage(doc);
    expect(doc.documentElement.lang).toBe('en');
    expect(doc.title).toContain('Beach Volleyball');
    expect(metas.get('meta[name="description"]')!.content).toContain('beach volleyball');
    expect(metas.get('meta[property="og:locale"]')!.content).toBe('en_US');
    setLang('de');
    applyDocumentLanguage(doc);
    expect(doc.documentElement.lang).toBe('de');
    expect(doc.title).toContain('Beach-Volleyball');
    expect(metas.get('meta[property="og:locale"]')!.content).toBe('de_DE');
  });
});

describe('language change', () => {
  it('createSetLanguage stores the choice, saves and switches; the effects re-render on change', () => {
    const { doc } = fakeDoc();
    const rerender = vi.fn();
    const off = installLanguageEffects({ rerenderVisible: rerender, doc });
    const session = { lang: null as 'de' | 'en' | null }, save = vi.fn();
    createSetLanguage({ session, saveSettings: save })('en');
    expect(session.lang).toBe('en');
    expect(save).toHaveBeenCalledOnce();
    expect(getLang()).toBe('en');
    expect(rerender).toHaveBeenCalledOnce();
    expect(doc.documentElement.lang).toBe('en');
    off();
  });
});
