import { existsSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const ROOT = resolve(import.meta.dirname, '../../..');
const rel = (file: string): string => relative(ROOT, file).replaceAll('\\', '/');

/** `roots` and every file their static imports reach; `late` also follows the `import()` calls it accepts. */
function reached(roots: readonly string[], late: (file: string) => boolean = () => false): Map<string, string> {
  const files = new Map<string, string>(), open = roots.map(f => join(ROOT, f));
  const find = (file: string, spec: string): string | undefined => [`${spec}.ts`, `${spec}/index.ts`].map(p => resolve(file, '..', p)).find(p => existsSync(p));
  while (open.length) {
    const file = open.pop()!;
    if (files.has(rel(file))) continue;
    const text = readFileSync(file, 'utf8');
    files.set(rel(file), text);
    for (const [, clause, spec] of text.matchAll(/^\s*(?:import|export)\s+(?!type\b)(?:([^'";]*?)\s+from\s+)?['"](\.[^'"]+)['"]/gm)) {
      const names = /^\{([\s\S]*)\}$/.exec(clause?.trim() ?? '')?.[1];
      if (names !== undefined && names.split(',').every(n => !n.trim() || n.trim().startsWith('type '))) continue;   // types only: no file at run time
      const target = find(file, spec);
      if (target) open.push(target);
    }
    for (const [, spec] of text.matchAll(/\bimport\('(\.[^']+)'\)/g)) {
      const target = find(file, spec);
      if (target && late(rel(target))) open.push(target);
    }
  }
  return files;
}
const ROOTS = ['src/main.ts', 'src/app/bootstrap.ts', 'src/app/wiring.ts'];
/** Files the start loads: from the entry and the two chunks it asks for at once (`main.ts`). */
const START = reached(ROOTS);
/** The start, and the code that loads later without being a late screen: nothing makes it wait for the late texts. */
const LATER = ['src/app/game-view.ts', 'src/app/online-match-code.ts', 'src/app/online-connection.ts', 'src/render/mode-scenes.ts', 'src/render/beach-picture.ts', 'src/data/news-text.ts', 'src/render/arenas/index.ts'];
/** Late code that is no screen, but waits for the late texts like one (`app/wire/online.ts`, `app/wiring.ts`), brings a late screen (`app/feedback.ts`), or is asked for by one that is mounted (`app/admin-feedback.ts`). */
const WAITS = ['src/app/feedback.ts', 'src/app/admin-feedback.ts', 'src/ui/components/online-return-texts.ts', 'src/ui/components/tour-offer.ts'];
const NO_WAIT = reached([...ROOTS, ...LATER], file => !WAITS.includes(file) && !file.startsWith('src/ui/screens/') && !file.startsWith('src/i18n/lang/'));

it('leaves the Settings, Account and match setup cards, the tournament and the connection code out of the start', () => {
  expect(START.size).toBeGreaterThan(300);
  expect([...START.keys()].filter(f => /^src\/(ui\/screens\/(settings|account|match-setup|tournament-setup|tournament-overlay)|net\/(webrtc|handshake|lockstep|runner))\.ts$/.test(f))).toEqual([]);
});

// The start used one small function of each (#3122).
it('leaves the achievement row and the invite list out of the start', () => {
  expect([...START.keys()].filter(f => /^src\/ui\/(components\/(achievement-row|achievement-list|quests)|screens\/referral)\.ts$/.test(f))).toEqual([]);
});

// The painted arenas draw their own visitors, so the drawings of the old beach are for old replays and the stand-in only (#3046).
it('leaves the visitors of the old beach out of the start and of the arenas', () => {
  const drawings = (files: Map<string, string>): string[] => [...files.keys()].filter(f => /^src\/render\/gimmicks\/(index|santa|octopus|castle)\.ts$/.test(f));
  expect(START.has('src/render/background.ts')).toBe(true);
  expect(drawings(START)).toEqual([]);
  expect(drawings(reached(['src/render/arenas/index.ts']))).toEqual([]);
});

// The styles of late screens stay out of the first load too (#3046): neither the menu nor a match, whose code loads later without waiting for them, may need a rule of them.
it('keeps the styles of late screens out of the start, and no code without a wait uses them', () => {
  const sheets = (file: string): string[] => [...readFileSync(join(ROOT, 'src/styles', file), 'utf8').matchAll(/^@import '\.\/([^']+)';/gm)].map(m => m[1]);
  const late = sheets('late.css');
  expect(late).toContain('screens/leaderboard.css');
  expect(sheets('index.css').filter(file => late.includes(file))).toEqual([]);
  const code = [...NO_WAIT].filter(([file]) => !file.startsWith('src/i18n/lang/')).map(([, text]) => text).concat(readFileSync(join(ROOT, 'index.html'), 'utf8')).join('\n');
  const inUse = (name: string): boolean => new RegExp(`(?<![\\w-])${name.slice(1)}(?![\\w-])`).test(code);
  const shown = late.flatMap(file => [...readFileSync(join(ROOT, 'src/styles', file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{/g)]
    .map(m => m[1].trim()).filter(selector => !selector.startsWith('@') && !/#m-(leaderboard|friends|watch|career|admin|replay-viewer)\b/.test(selector))
    // `you` marks the own row of a ranking; the start names it for other things. `#replay-toggle` stands in the replay viewer.
    .filter(selector => selector !== '.you small' && !selector.startsWith('#replay-toggle'))
    .filter(selector => (selector.match(/[.#][a-z][\w-]*/gi) ?? []).every(inUse)).map(selector => `${file}: ${selector}`));
  expect(shown).toEqual([]);
});

const LATE_FILES = import.meta.glob<Record<string, Record<string, unknown>>>('../../../src/i18n/lang/*/late.ts', { eager: true });
const START_TEXTS = import.meta.glob<Record<string, Record<string, unknown>>>('../../../src/i18n/lang/*/start.ts', { eager: true });
const table = (modules: typeof LATE_FILES, lang: string): Record<string, unknown> => {
  const module = Object.entries(modules).find(([path]) => path.includes(`/lang/${lang}/`))?.[1];
  return module ? Object.values(module)[0] : {};
};

describe('texts of the late screens', () => {
  const late = Object.keys(table(LATE_FILES, 'de'));

  it('has the same late keys in every language, none of them in the start part too', async () => {
    const { LANGS } = await import('../../../src/i18n');
    expect(late.length).toBeGreaterThan(400);
    for (const lang of LANGS) {
      expect(Object.keys(table(LATE_FILES, lang)).sort(), lang).toEqual([...late].sort());
      expect(late.filter(key => key in table(START_TEXTS, lang)), lang).toEqual([]);
    }
  });

  // Every page of the first load carries the start part, often in two languages (#2980).
  it('keeps the texts of the wardrobe, the shop, the achievements, the pad claim and the tournament out of the start', () => {
    const start = Object.keys(table(START_TEXTS, 'de'));
    expect(start.length).toBeGreaterThan(400);
    expect(start.filter(key => /^(screens\.(inv\.(back|equip|equipped|ownSets|items|categories)|shop\.(buy|sets|buying)|ach\.filter\w+|padClaim\.(title|prompt|start))|menu\.(news\.(title|prev|next)|tour\.\w+|tsetup\.(title|format|start|addPlayer)))$/.test(key))).toEqual([]);
  });

  // Only the Goals screen, the invite list and toasts that wait for the late texts show these (#3122).
  it('keeps the achievements, the goals and the invite list out of the start', () => {
    const extra = (texts: Record<string, unknown>): string[] => Object.keys(texts).filter(key => /^(ach|quests|referral|screens\.ach)\./.test(key));
    expect(extra(table(START_TEXTS, 'de')).sort()).toEqual([
      'quests.claimCount', 'quests.refused.ended', 'quests.refused.other', 'quests.refused.profile', 'quests.refused.unfinished', 'quests.title',
      'referral.offer.accept', 'referral.offer.body', 'referral.offer.bodyNameless', 'referral.offer.decline', 'referral.offer.title', 'referral.toast', 'referral.toastSub',
      'screens.ach.claimedTitle', 'screens.ach.markLocked', 'screens.ach.rewardReady', 'screens.ach.secretUnlocked',
    ]);
    expect(extra(table(LATE_FILES, 'de')).length).toBeGreaterThan(280);
  });

  // Every costume adds names in eight languages, so they must not grow the first load (#2947).
  it('keeps the names of items, colours, sets, categories and seasons out of the start', () => {
    const names = (texts: Record<string, unknown>): string[] => Object.keys(texts).filter(key => /^screens\.(item|variant|cosmeticSet|setCategory|part|inv\.cat|shop\.season(Name)?)\./.test(key));
    expect(names(table(START_TEXTS, 'de'))).toEqual([]);
    expect(names(table(LATE_FILES, 'de')).length).toBeGreaterThan(300);
  });

  /** Files without a wait that may name an item, set, category or season, and why no id stays on the screen (#2947). */
  const MAY_NAME: Readonly<Record<string, string>> = {
    'src/ui/text-keys.ts': 'defines the builders',
    'src/ui/item-label.ts': 'defines itemLabel and variantName',
    'src/ui/cosmetic-tiles.ts': 'the tiles stand in the wardrobe only; other files take its icons and colours',
    'src/app/profile-feedback.ts': 'reads the name when a purchase starts, and only the wardrobe sells',
    'src/ui/components/award-presenter.ts': 'the result board writes the names again when the late texts arrive',
  };

  // A late key on the first screen would show its name until the late part is there.
  it('holds no text the start, or later code that is no late screen, can show', () => {
    for (const file of LATER) expect(START.has(file), file).toBe(false);
    expect(NO_WAIT.size).toBeGreaterThan(START.size + LATER.length);
    expect(late.length).toBeGreaterThan(0);
    const keys = new Set(late), found: string[] = [];
    for (const [file, text] of [...NO_WAIT, ['index.html', readFileSync(join(ROOT, 'index.html'), 'utf8')] as const]) {
      if (file.startsWith('src/i18n/lang/')) continue;
      for (const [, key] of text.matchAll(/['"`]([a-z][\w-]*(?:\.[\w-]+)+)['"`]/gi)) if (keys.has(key)) found.push(`${file}: ${key}`);
      // `cosmetic-tiles` names the season on wardrobe tiles only.
      if (file !== 'src/ui/text-keys.ts' && file !== 'src/ui/cosmetic-tiles.ts' && /\b(seasonKey|seasonNameKey)\(/.test(text)) found.push(`${file}: builds the late keys of the theme weeks`);
      if (file === 'src/ui/text-keys.ts') continue;   // its builders are checked by their users below
      // It defines the getters; the unlock toast waits for the texts, and `lazy-screens.spec.ts` proves that the home screen reads none (#3122).
      if (file === 'src/data/achievements.ts') continue;
      for (const [, prefix] of text.matchAll(/['"`]([a-z][\w-]*(?:\.[\w-]+)*\.[\w-]*)(?:\$\{|['"`]\s*\+)/gi)) {
        const hit = late.find(key => key.startsWith(prefix));
        if (hit) found.push(`${file}: ${prefix}… reaches ${hit}`);
      }
      if (/\b(adminFieldKey|visitModeKey|relayStateKey|connectFailureKey)\b/.test(text)) found.push(`${file}: builds admin keys`);
      const name = /\b(itemPartKey|variantKey|cosmeticSetKey|setCategoryKey|seasonKey|seasonNameKey|inventoryCategoryKey|headShapeKey|itemLabel|variantName)\b/.exec(text)?.[1];
      if (name && !(file in MAY_NAME)) found.push(`${file}: names an item, set, category or season (${name})`);
    }
    expect(found).toEqual([]);
    expect(Object.keys(MAY_NAME).filter(file => !NO_WAIT.has(file)), 'no longer needed').toEqual([]);
  });
});

describe('loading the late part', () => {
  const START_KEY = 'menu.main.play' as never, LATE_KEY = 'screens.credits.tribute' as never;
  const fresh = async () => { vi.resetModules(); return import('../../../src/i18n'); };
  const FR_LATE = '../../../src/i18n/lang/fr/late', FR_START = '../../../src/i18n/lang/fr/start';
  const FR_LATE_TEXT = table(LATE_FILES, 'fr')[LATE_KEY];
  beforeEach(() => { vi.resetModules(); vi.doUnmock(FR_LATE); vi.doUnmock(FR_START); });
  /** Holds a file back until the returned function runs. */
  const holdBack = (file: string): () => void => {
    let release!: () => void;
    const held = new Promise<void>(resolve => { release = resolve; });
    vi.doMock(file, async () => { await held; return vi.importActual(file); });
    return release;
  };

  // Onboarding: the player picks a language while the menu's idle load fetches the late texts of the old one.
  it.each(['en', 'de', 'es'] as const)('brings the late texts along when they were asked for during a switch from %s to fr', async from => {
    const release = holdBack(FR_START), i18n = await fresh();
    const { createSetLanguage } = await import('../../../src/app/language');
    await i18n.loadLang(from); i18n.setLang(from);
    const shown: string[] = [];
    i18n.onLangChange(() => { shown.push(i18n.t(LATE_KEY)); });
    const switched = createSetLanguage({ session: { lang: from }, saveSettings: async () => {} })('fr');
    await i18n.loadLateTexts();
    release();
    expect(await switched).toBe(true);
    expect(shown).toEqual([FR_LATE_TEXT]);
  });

  it('waits for the late texts of the language that became active meanwhile', async () => {
    const release = holdBack('../../../src/i18n/lang/de/late'), i18n = await fresh();
    await i18n.loadLang('fr'); await i18n.loadLang('de'); i18n.setLang('de');
    const texts = i18n.loadLateTexts();
    i18n.setLang('fr');
    release(); await texts;
    expect(i18n.t(LATE_KEY)).toBe(FR_LATE_TEXT);
    vi.doUnmock('../../../src/i18n/lang/de/late');
  });

  it('fetches the late texts of the active language even while a fallback table has the text', async () => {
    const i18n = await fresh();
    await i18n.loadLang('fr'); await i18n.loadLang('en'); i18n.setLang('en');
    await i18n.loadLateTexts();
    i18n.setLang('fr');
    const redraw = vi.fn();
    i18n.onLangChange(redraw);
    i18n.t(LATE_KEY);
    await vi.waitFor(() => expect(redraw).toHaveBeenCalledWith('fr'));
    expect(i18n.t(LATE_KEY)).toBe(FR_LATE_TEXT);
  });

  it('does not stop the start when the late texts an address asked for fail', async () => {
    vi.doMock(FR_LATE, () => { throw new Error('offline'); });
    const i18n = await fresh();
    const { applyLanguage } = await import('../../../src/app/language');
    await i18n.loadLang('en'); i18n.setLang('en');
    await i18n.loadLateTexts();
    await applyLanguage('fr', 'en');
    expect(i18n.getLang()).toBe('fr');
    expect(i18n.t(START_KEY)).toBe(table(START_TEXTS, 'fr')[START_KEY]);
    await expect(i18n.lateTextsSettled()).resolves.toBeUndefined();
    await expect(i18n.loadLateTexts()).rejects.toThrow();   // a late card still reports it
  });

  it('comes on demand, in the active language', async () => {
    const i18n = await fresh();
    await i18n.loadLang('fr'); i18n.setLang('fr');
    expect(i18n.t(START_KEY)).not.toBe(START_KEY);
    await i18n.loadLateTexts();
    expect(i18n.t(LATE_KEY)).not.toBe(LATE_KEY);
  });

  it('comes with the start part of the next language once it was asked for, so a switch shows no key', async () => {
    const i18n = await fresh();
    await i18n.loadLang('de'); i18n.setLang('de');
    await i18n.loadLateTexts();
    expect(i18n.isLoaded('fr')).toBe(false);
    await i18n.loadLang('fr'); i18n.setLang('fr');
    expect(i18n.t(LATE_KEY)).not.toBe(LATE_KEY);
  });

  it('counts a language as not loaded while its late part is missing but wanted', async () => {
    const i18n = await fresh();
    await i18n.loadLang('fr');
    await i18n.loadLang('de'); i18n.setLang('de');
    expect(i18n.isLoaded('fr')).toBe(true);
    await i18n.loadLateTexts();
    expect(i18n.isLoaded('fr')).toBe(false);
  });

  it('fetches itself on a miss and redraws, without a fallback table', async () => {
    const i18n = await fresh();
    await i18n.loadLang('fr'); i18n.setLang('fr');
    const redraw = vi.fn();
    i18n.onLangChange(redraw);
    expect(i18n.t(LATE_KEY)).toBe(LATE_KEY);
    await vi.waitFor(() => expect(redraw).toHaveBeenCalledWith('fr'));
    expect(i18n.t(LATE_KEY)).not.toBe(LATE_KEY);
    expect(i18n.isLoaded('en')).toBe(false);
  });

  it('rejects when it does not arrive, and a later call tries again', async () => {
    let fail = true;
    vi.doMock(FR_LATE, async () => { if (fail) throw new Error('offline'); return vi.importActual(FR_LATE); });
    const i18n = await fresh();
    await i18n.loadLang('fr'); i18n.setLang('fr');
    await expect(i18n.loadLateTexts()).rejects.toThrow();
    expect(i18n.t(START_KEY)).not.toBe(START_KEY);
    fail = false;
    await i18n.loadLateTexts();
    expect(i18n.t(LATE_KEY)).not.toBe(LATE_KEY);
  });
});
