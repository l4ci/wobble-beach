import { afterEach, describe, expect, it, vi } from 'vitest';
import { de } from '../../../src/i18n/lang/de';
import { en } from '../../../src/i18n/lang/en';
import { COMPLETE_LANGS } from '../../../src/i18n/registry';
import { LANGS, loadLang, detectLang, getLang, langLabel, onLangChange, setLang, t, tList } from '../../../src/i18n';

afterEach(() => setLang('de'));

describe('detectLang', () => {
  it('maps German browsers to de and English browsers to en', () => {
    expect(detectLang('de')).toBe('de');
    expect(detectLang('de-AT')).toBe('de');
    expect(detectLang('en-US')).toBe('en');
    expect(detectLang('EN')).toBe('en');
  });
  it('maps browsers of the six newer languages to their own language', () => {
    for (const [tag, code] of [['es-MX', 'es'], ['it', 'it'], ['fr-FR', 'fr'], ['pl-PL', 'pl'], ['tr', 'tr'], ['da-DK', 'da']] as const) expect(detectLang(tag)).toBe(code);
  });
  it('falls back to English for everything else', () => {
    expect(detectLang('sv-SE')).toBe('en');
    expect(detectLang('')).toBe('en');
    expect(detectLang(undefined)).toBe('en');
    expect(detectLang(null)).toBe('en');
  });
});

describe('language state', () => {
  it('starts German (source language) and switches', () => {
    expect(getLang()).toBe('de');
    setLang('en');
    expect(getLang()).toBe('en');
  });
  it('notifies listeners on change only, and unsubscribes', () => {
    const cb = vi.fn();
    const off = onLangChange(cb);
    setLang('en'); setLang('en');
    expect(cb).toHaveBeenCalledTimes(1);
    expect(cb).toHaveBeenCalledWith('en');
    off(); setLang('de');
    expect(cb).toHaveBeenCalledTimes(1);
  });
  it('names every language in English and in itself, the active one only in itself (#2163)', () => {
    setLang('en');
    expect(langLabel('de')).toBe('German / Deutsch');
    expect(langLabel('en')).toBe('English');
    setLang('de');
    expect(langLabel('de')).toBe('Deutsch');
    expect(langLabel('es')).toBe('Spanish / Español');
  });
});

describe('t / tList', () => {
  // The dictionaries are empty at the core step; areas fill them. These tests use the real tables once they have keys.
    it('returns the key itself for an unknown key (visible, never throws)', () => {
    expect(t('does.not.exist' as never)).toBe('does.not.exist');
    expect(tList('does.not.exist' as never)).toEqual([]);
  });
  it('interpolates {params}', () => {
    // keys are covered by the parity test; interpolation is exercised through a throwaway German entry
    (de as Record<string, unknown>)['test.hello'] = 'Hallo {name}, {n} mal';
    (en as Record<string, unknown>)['test.hello'] = 'Hello {name}, {n} times';
    try {
      expect(t('test.hello' as never, { name: 'Ann', n: 2 })).toBe('Hallo Ann, 2 mal');
      setLang('en');
      expect(t('test.hello' as never, { name: 'Ann', n: 2 })).toBe('Hello Ann, 2 times');
      expect(t('test.hello' as never)).toBe('Hello {name}, {n} times');
    } finally { delete (de as Record<string, unknown>)['test.hello']; delete (en as Record<string, unknown>)['test.hello']; }
  });
  it('picks the singular or plural form from {n|one|other}', () => {
    (de as Record<string, unknown>)['test.plural'] = '{n} {n|Spiel|Spiele}, {m} {m|Sieg|Siege}';
    (en as Record<string, unknown>)['test.plural'] = '{n} {n|game|games}, {m} {m|win|wins}';
    try {
      const k = 'test.plural' as never;
      expect(t(k, { n: 0, m: 1 })).toBe('0 Spiele, 1 Sieg');
      expect(t(k, { n: 1, m: 2 })).toBe('1 Spiel, 2 Siege');
      setLang('en');
      expect(t(k, { n: 0, m: 1 })).toBe('0 games, 1 win');
      expect(t(k, { n: 1, m: 2 })).toBe('1 game, 2 wins');
      expect(t(k, { n: 2, m: 0 })).toBe('2 games, 0 wins');
    } finally { delete (de as Record<string, unknown>)['test.plural']; delete (en as Record<string, unknown>)['test.plural']; }
  });
  it('renders five Polish referrals with the many form', async () => {
    await loadLang('pl'); setLang('pl');
    expect(t('referral.toastSub', { n: 5 })).toBe('5 zaproszeń dało ci złoto. Dotknij, aby zobaczyć.');
  });
  it.each([
    [0, '0 zaproszeń dało ci złoto. Dotknij, aby zobaczyć.'],
    [1, '1 zaproszenie dało ci złoto. Dotknij, aby zobaczyć.'],
    [2, '2 zaproszenia dały ci złoto. Dotknij, aby zobaczyć.'],
    [3, '3 zaproszenia dały ci złoto. Dotknij, aby zobaczyć.'],
    [4, '4 zaproszenia dały ci złoto. Dotknij, aby zobaczyć.'],
    [11, '11 zaproszeń dało ci złoto. Dotknij, aby zobaczyć.'],
    [12, '12 zaproszeń dało ci złoto. Dotknij, aby zobaczyć.'],
    [14, '14 zaproszeń dało ci złoto. Dotknij, aby zobaczyć.'],
    [21, '21 zaproszeń dało ci złoto. Dotknij, aby zobaczyć.'],
    [22, '22 zaproszenia dały ci złoto. Dotknij, aby zobaczyć.'],
    [25, '25 zaproszeń dało ci złoto. Dotknij, aby zobaczyć.'],
    [101, '101 zaproszeń dało ci złoto. Dotknij, aby zobaczyć.'],
    [102, '102 zaproszenia dały ci złoto. Dotknij, aby zobaczyć.'],
    [112, '112 zaproszeń dało ci złoto. Dotknij, aby zobaczyć.'],
  ] as const)('uses Polish plural boundaries for %i referrals', async (n, expected) => {
    await loadLang('pl'); setLang('pl');
    expect(t('referral.toastSub', { n })).toBe(expected);
  });
  it('keeps two-form compatibility alongside three forms, missing parameters and other categories', async () => {
    await loadLang('pl'); setLang('pl');
    const pl = await catalogue('pl');
    const key = 'test.plural-compatibility' as never;
    pl[key] = '{n}: {n|one|few|remaining} / {n|singular|plural}; {m|one|few|remaining}';
    try {
      expect(t(key, { n: 1 })).toBe('1: one / singular; {m|one|few|remaining}');
      expect(t(key, { n: 2 })).toBe('2: few / plural; {m|one|few|remaining}');
      expect(t(key, { n: '5' })).toBe('5: remaining / plural; {m|one|few|remaining}');
      // Fractions select Polish `other`; the optional third form is the remaining-category fallback.
      expect(t(key, { n: 1.5 })).toBe('1.5: remaining / plural; {m|one|few|remaining}');
      expect(t(key, { m: 22 })).toBe('{n}: {n|one|few|remaining} / {n|singular|plural}; few');
      expect(t(key, {})).toBe('{n}: {n|one|few|remaining} / {n|singular|plural}; {m|one|few|remaining}');
      expect(t(key)).toBe('{n}: {n|one|few|remaining} / {n|singular|plural}; {m|one|few|remaining}');
    } finally { delete pl[key]; }
  });
  it('uses singular in the real counted messages', () => {
    setLang('en');
    expect(t('hud.stats.longest', { n: 1 })).toBe('Longest rally: 1 touch');
    expect(t('menu.tour.doneSub', { n: 4, games: 1 })).toBe('4 players · 1 game');
    expect(t('account.save.summary', { count: 1, names: 'A', games: 1, wins: 1, xp: 5, best: 1, career: 3, careerMax: 20 })).toContain('1 profile: A · 1 game · 1 win');
    setLang('de');
    expect(t('hud.stats.longest', { n: 1 })).toBe('Längster Ballwechsel: 1 Berührung');
    expect(t('menu.tour.doneSub', { n: 4, games: 1 })).toBe('4 Spieler · 1 Spiel');
    expect(t('account.save.summary', { count: 1, names: 'A', games: 1, wins: 1, xp: 5, best: 1, career: 3, careerMax: 20 })).toContain('1 Profil: A · 1 Spiel · 1 Sieg');
  });
  it.each([
    ['en', ['0 open quests', '1 open quest', '2 open quests']],
    ['de', ['0 offene Quests', '1 offene Quest', '2 offene Quests']],
  ] as const)('pluralises the open quest count in %s', (lang, labels) => {
    setLang(lang);
    labels.forEach((label, n) => expect(t('quests.openCount', { n })).toBe(label));
  });
  it('tries English before German when the chosen table lacks a key', () => {
    const key = 'test.only-en';
    (en as Record<string, unknown>)[key] = 'English fallback';
    try { expect(t(key as never)).toBe('English fallback'); }
    finally { delete (en as Record<string, unknown>)[key]; }
  });
  it('falls back to German when a language lacks a key', () => {
    (de as Record<string, unknown>)['test.only-de'] = 'nur deutsch';
    try { setLang('en'); expect(t('test.only-de' as never)).toBe('nur deutsch'); }
    finally { delete (de as Record<string, unknown>)['test.only-de']; }
  });
});

const D: Record<string, string | readonly string[]> = de;
const catalogue = async (code: string): Promise<Record<string, string | readonly string[]>> =>
  (await import(`../../../src/i18n/lang/${code}/index.ts`) as Record<string, Record<string, string | readonly string[]>>)[code];

it.each([
  ['es', 'El oro y los objetos ganados como invitado no se transfieren a tu cuenta.'],
  ['it', 'L’oro e gli oggetti ottenuti come ospite non vengono trasferiti al tuo account.'],
  ['pl', 'Złoto i przedmioty zdobyte jako gość nie są przenoszone na twoje konto.'],
  ['fr', 'L’or et les objets gagnés en tant qu’invité ne sont pas transférés sur ton compte.'],
  ['tr', 'Misafir olarak oynarken kazandığın altın ve eşyalar hesabına aktarılmaz.'],
  ['da', 'Guld og genstande optjent som gæst bliver ikke overført til din konto.'],
] as const)('translates the guest import note in %s', async (code, expected) => {
  await loadLang(code); setLang(code);
  expect(t('account.save.guestImportNote')).toBe(expected);
});

// Exact matches are candidates, not proof: shared names and loanwords can be valid translations.
const ENGLISH_TEXT_ALLOWLIST = new Set(['Wobble Beach', 'Discord', 'GitHub', 'XP', 'FPS', 'OK']);
type Catalogue = Record<string, string | readonly string[]>;
function warnEnglishText(code: string, translated: Catalogue, english: Catalogue): void {
  const findings: string[] = [];
  const texts = (value: string | readonly string[] | undefined): readonly string[] =>
    typeof value === 'string' ? [value] : value ?? [];
  for (const [key, value] of Object.entries(translated)) {
    texts(value).forEach((text, index) => {
      if (text === texts(english[key])[index] && !ENGLISH_TEXT_ALLOWLIST.has(text)) {
        findings.push(`${key}${Array.isArray(value) ? `[${index}]` : ''}: ${text}`);
      }
    });
  }
  if (findings.length) console.warn(`[i18n] Possible untranslated English in ${code}:\n${findings.join('\n')}`);
}

describe('English text guard (warning only)', () => {
  it('reports text and list entries, skips allowed names and translations, and does not throw', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      expect(() => warnEnglishText('es', {
        note: 'Guest gold stays here.', names: ['Wobble Beach', 'Play again'], translated: 'Jugar',
      }, {
        note: 'Guest gold stays here.', names: ['Wobble Beach', 'Play again'], translated: 'Play',
      })).not.toThrow();
      expect(warn).toHaveBeenCalledExactlyOnceWith('[i18n] Possible untranslated English in es:\nnote: Guest gold stays here.\nnames[1]: Play again');
    } finally { warn.mockRestore(); }
  });
  // Maintainer decision on #2272: catalogue findings warn, never fail the suite.
  it.each(LANGS.filter(code => code !== 'en'))('reports remaining English text in %s', async code => {
    warnEnglishText(code, await catalogue(code), en);
  });
});

describe('dictionary parity', () => {
  it('registers all eight public languages', () => { expect([...LANGS]).toEqual(['de', 'en', 'es', 'it', 'pl', 'fr', 'tr', 'da']); });
  it.each(COMPLETE_LANGS)('complete %s has exactly the German keys', async code => {
    expect(Object.keys(await catalogue(code)).sort()).toEqual(Object.keys(de).sort());
  });
  it.each(COMPLETE_LANGS)('%s preserves text/list shape, list lengths, placeholders, plural forms and markup', async code => {
    const E = await catalogue(code);
    const params = (s: string) => [...s.matchAll(/\{(\w+)(?:\|[^{}]*)?\}/g)].map(m => m[1]).sort();
    for (const k of Object.keys(de) as string[]) {
      const d = D[k], e = E[k];
      expect(Array.isArray(e), k).toBe(Array.isArray(d));
      if (Array.isArray(d)) {
        expect((e as readonly string[]).length, k).toBe(d.length);
        (d as readonly string[]).forEach((s, i) => expect(params((e as readonly string[])[i]), `${k}[${i}]`).toEqual(params(s)));
      } else expect(params(e as string), k).toEqual(params(d as string));
      const texts = (m: string | readonly string[]) => typeof m === 'string' ? [m] : m;
      for (const [i, text] of texts(d).entries()) {
        const translation = texts(e)[i];
        const plurals = (s: string) => [...s.matchAll(/\{(\w+)\|([^{}]*)\}/g)];
        expect(plurals(translation).map(m => m[1]), `${k}: plural occurrence order`).toEqual(plurals(text).map(m => m[1]));
        for (const match of plurals(translation)) {
          const forms = match[2].split('|');
          expect(forms.length, `${k}: plural arity`).toBe(code === 'pl' ? 3 : 2);
          if (code === 'pl') expect(forms.every(form => form.trim() !== ''), `${k}: Polish plural forms are filled`).toBe(true);
        }
        const tags = (s: string) => s.match(/<[^>]*>/g) ?? [];
        expect(tags(translation), `${k}: markup`).toEqual(tags(text));
      }
      const empty = (s: string) => s.trim() === '';
      expect(Array.isArray(e) ? (e as readonly string[]).some(empty) : empty(e as string), `${k} is empty`).toBe(false);
    }
  });
});

it.each([['es', ['0 misiones pendientes', '1 misión pendiente', '2 misiones pendientes']], ['it', ['0 missioni aperte', '1 missione aperta', '2 missioni aperte']]] as const)('renders counted quests in unpublished %s', async (lang, expected) => {
  await loadLang(lang); setLang(lang);
  expected.forEach((text, n) => expect(t('quests.openCount', { n })).toBe(text));
});


it.each([
  ['fr', ['0 quête restante', '1 quête restante', '2 quêtes restantes']],
  ['pl', ['0 otwartych zadań', '1 otwarte zadanie', '2 otwarte zadania']],
] as const)('renders counted quests in unpublished %s', async (lang, expected) => {
  await loadLang(lang); setLang(lang);
  expected.forEach((text, n) => expect(t('quests.openCount', { n })).toBe(text));
});

it.each([
  [0, 'odbić', 'profili', 'meczów', 'wygranych'],
  [1, 'odbicie', 'profil', 'mecz', 'wygrana'],
  [2, 'odbicia', 'profile', 'mecze', 'wygrane'],
  [5, 'odbić', 'profili', 'meczów', 'wygranych'],
  [12, 'odbić', 'profili', 'meczów', 'wygranych'],
  [22, 'odbicia', 'profile', 'mecze', 'wygrane'],
  [25, 'odbić', 'profili', 'meczów', 'wygranych'],
] as const)('inflects Polish count labels at %i', async (n, touches, profiles, games, wins) => {
  await loadLang('pl'); setLang('pl');
  expect(t('hud.stats.longest', { n })).toBe(`Najdłuższa wymiana: ${n} ${touches}`);
  expect(t('account.save.summary', { count: n, names: 'Ada', games: n, wins: n, xp: 5, best: 1, career: 3, careerMax: 20 }))
    .toBe(`${n} ${profiles}: Ada · ${n} ${games} · ${n} ${wins} · 5 XP · najlepsza seria: 1 · etap kariery 3/20`);
});

it.each([
  [1, '1 otwarte zadanie', '1 nagroda do odebrania', 'Gracze: 4 · 1 mecz', 'Zagraj 1 mecz w trybie Turbo i ukończ go bez poddania się.'],
  [2, '2 otwarte zadania', '2 nagrody do odebrania', 'Gracze: 4 · 2 mecze', 'Zagraj 2 mecze w trybie Turbo i ukończ je bez poddania się.'],
  [5, '5 otwartych zadań', '5 nagród do odebrania', 'Gracze: 4 · 5 meczów', 'Zagraj 5 meczów w trybie Turbo i ukończ je bez poddania się.'],
] as const)('inflects Polish quests, rewards and tournament games at %i', async (n, open, claim, tournament, turbo) => {
  await loadLang('pl'); setLang('pl');
  expect(t('quests.openCount', { n })).toBe(open);
  expect(t('quests.claimCount', { n })).toBe(claim);
  expect(t('screens.ach.openClaims', { n })).toBe(claim);
  expect(t('menu.tour.doneSub', { n: 4, games: n })).toBe(tournament);
  expect(t('quests.help.D08', { n })).toBe(turbo);
});

it('inflects Polish event time units independently', async () => {
  await loadLang('pl'); setLang('pl');
  expect(t('event.remainingDays', { days: 1, hours: 2 })).toBe('Do końca: 1 dzień i 2 godziny');
  expect(t('event.remainingDays', { days: 2, hours: 1 })).toBe('Do końca: 2 dni i 1 godzina');
  expect(t('event.remainingDays', { days: 5, hours: 12 })).toBe('Do końca: 5 dni i 12 godzin');
  expect(t('event.remainingHours', { hours: 22, minutes: 25 })).toBe('Do końca: 22 godziny i 25 minut');
  expect(t('event.remainingHours', { hours: 5, minutes: 1 })).toBe('Do końca: 5 godzin i 1 minuta');
  expect(t('event.remainingMinutes', { minutes: 2 })).toBe('Do końca: 2 minuty');
  expect(t('event.remainingMinutes', { minutes: 12 })).toBe('Do końca: 12 minut');
  expect(t('event.bannerDays', { days: 1 })).toBe('1 dzień');
  expect(t('event.bannerDays', { days: 22 })).toBe('22 dni');
  expect(t('event.bannerDays', { days: 25 })).toBe('25 dni');
});
