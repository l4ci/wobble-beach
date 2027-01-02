import { existsSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import ts from 'typescript';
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
/** Late code that is no screen, but waits for the late texts like one (`app/wire/online.ts`, `app/wiring.ts`, `app/wire/push.ts`), brings a late screen (`app/feedback.ts`), or is asked for by one that is mounted (`app/admin-feedback.ts`). */
const WAITS = ['src/ui/components/room-friends.ts', 'src/app/feedback.ts', 'src/app/touch-editor.ts', 'src/app/rating-ask-card.ts', 'src/app/admin-feedback.ts', 'src/ui/components/online-return-texts.ts', 'src/ui/components/tour-offer.ts', 'src/ui/components/push-offer.ts'];
/** The admin screens (`app/wire/screens.ts`) and what a mounted one asks for (`app/admin-feedback.ts`): they alone wait for the admin texts (#3129). */
const ADMIN_SCREENS = /^src\/(ui\/screens\/admin(-[\w-]+)?|app\/admin-feedback)\.ts$/;
/** Everything a player can reach without them, late screens included. */
const NO_ADMIN = reached(ROOTS, file => !ADMIN_SCREENS.test(file) && !file.startsWith('src/i18n/lang/'));
const NO_WAIT = reached([...ROOTS, ...LATER], file => !WAITS.includes(file) && !file.startsWith('src/ui/screens/') && !file.startsWith('src/i18n/lang/'));

/** The builders of `ui/text-keys.ts` that make late keys. */
const GOAL_KEYS = ['questGoalKey', 'questHelpKey'];
const ADMIN_KEYS = ['adminFieldKey', 'adminPlaytestKey', 'adminNumberKey', 'visitModeKey', 'relayStateKey', 'connectFailureKey'];
const ITEM_KEYS = ['itemPartKey', 'variantKey', 'cosmeticSetKey', 'setCategoryKey', 'seasonKey', 'seasonNameKey', 'inventoryCategoryKey', 'headShapeKey'];
/** The getters that read late texts. */
const GETTERS: Readonly<Record<string, readonly string[]>> = { AchievementDef: ['name', 'tiers'], AchievementUnlock: ['title', 'sub'] };

/**
 * Places in `files` that build a goal key or read a text getter of an achievement, as `file:line what`, outside the first
 * argument of `withLateTexts`. The type checker tells an achievement's `name` from any other (#3127). `virtual` adds files by text.
 */
function lateReads(files: readonly string[], virtual: Readonly<Record<string, string>>): string[] {
  const { options } = ts.convertCompilerOptionsFromJson(ts.readConfigFile(join(ROOT, 'tsconfig.json'), ts.sys.readFile).config.compilerOptions, ROOT);
  const host = ts.createCompilerHost(options), { fileExists, readFile } = host;
  host.fileExists = file => rel(file) in virtual || fileExists(file);
  host.readFile = file => virtual[rel(file)] ?? readFile(file);
  const program = ts.createProgram(files.map(f => join(ROOT, f)), options, host), checker = program.getTypeChecker();
  const getters = new Map<ts.Declaration, string>();
  for (const source of program.getSourceFiles()) for (const node of source.statements) {
    if (!ts.isInterfaceDeclaration(node) || !rel(source.fileName).startsWith('src/')) continue;
    for (const member of node.members) if (member.name && GETTERS[node.name.text]?.includes(member.name.getText(source))) getters.set(member, `${node.name.text}.${member.name.getText(source)}`);
  }
  expect([...getters.values()].sort(), 'the getters still exist').toEqual(Object.entries(GETTERS).flatMap(([type, names]) => names.map(n => `${type}.${n}`)).sort());
  const getterOf = (symbol: ts.Symbol | undefined): string | undefined => symbol?.declarations?.map(d => getters.get(d)).find(Boolean);
  const found: string[] = [];
  for (const file of files) {
    const source = program.getSourceFile(join(ROOT, file))!;
    const visit = (node: ts.Node): void => {
      if (ts.isImportDeclaration(node)) return;
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'withLateTexts') { node.arguments.slice(1).forEach(visit); return; }
      let what: string | undefined;
      if (ts.isIdentifier(node) && GOAL_KEYS.includes(node.text) && file !== 'src/ui/text-keys.ts') what = node.text;
      else if (ts.isPropertyAccessExpression(node)) what = getterOf(checker.getSymbolAtLocation(node.name));
      else if (ts.isBindingElement(node) && ts.isObjectBindingPattern(node.parent)) what = getterOf(checker.getTypeAtLocation(node.parent).getProperty((node.propertyName ?? node.name).getText(source)));
      if (what) found.push(`${file}:${source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1} ${what}`);
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return found;
}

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
  // `home-arrangement.ts` names the rating card to say what gives way to it; the late code builds the card.
  const code = [...NO_WAIT].filter(([file]) => !file.startsWith('src/i18n/lang/') && file !== 'src/ui/home-arrangement.ts').map(([, text]) => text).concat(readFileSync(join(ROOT, 'index.html'), 'utf8')).join('\n');
  const inUse = (name: string): boolean => new RegExp(`(?<![\\w-])${name.slice(1)}(?![\\w-])`).test(code);
  const shown = late.flatMap(file => [...readFileSync(join(ROOT, 'src/styles', file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{/g)]
    .map(m => m[1].trim()).filter(selector => !selector.startsWith('@') && !/#m-(leaderboard|friends|watch|career|admin|replay-viewer|touch)\b/.test(selector))
    // `you` marks the own row of a ranking; the start names it for other things. `#replay-toggle` stands in the replay viewer.
    .filter(selector => selector !== '.you small' && !selector.startsWith('#replay-toggle'))
    .filter(selector => (selector.match(/[.#][a-z][\w-]*/gi) ?? []).every(inUse)).map(selector => `${file}: ${selector}`));
  expect(shown).toEqual([]);
});

// The second late sheet (#3260) has the styles of Goals and the wardrobe. Its classes come from markup builders outside `ui/screens/`,
// which the start imports for other exports, so those files are left out by name, each for its reason. A new user of a class still fails.
it('keeps the styles of Goals and the wardrobe out of the start, and no code without a wait shows them', () => {
  const builders = [
    'src/ui/cosmetic-tiles.ts',   // the colour dots and the toasts take colours and drawn icons, which need no rule of the sheet
    'src/ui/components/gold-chip.ts',   // the home takes the coin; `ov-head` and the rarity filter stand in the wardrobe only
    'src/ui/components/quest-icons.ts',   // the home takes the check and the saving mark, styled by quests.css
    'src/ui/components/scroll-fade.ts',   // names the scrolling areas it watches once they stand
    'src/ui/components/help-tip.ts',   // names the rarity filter's trigger, which it does not build
    'src/app/menu-scene-layout.ts',   // measures the wardrobe while it is open
  ];
  const code = [...NO_WAIT].filter(([file]) => !file.startsWith('src/i18n/lang/') && !builders.includes(file)).map(([, text]) => text.replace(/^import .*$/gm, ''))
    .concat(readFileSync(join(ROOT, 'index.html'), 'utf8')).join('\n');
  const inUse = (name: string): boolean => new RegExp(`(?<![\\w-])${name.slice(1)}(?![\\w-])`).test(code);
  const imports = [...readFileSync(join(ROOT, 'src/styles/late-collection.css'), 'utf8').matchAll(/^@import '\.\/([^']+)';/gm)].map(m => m[1]!);
  expect(imports).toContain('screens/wardrobe.css');
  const shown = imports.flatMap(file => [...readFileSync(join(ROOT, 'src/styles', file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{/g)]
    .map(m => m[1]!.trim()).filter(selector => !selector.startsWith('@') && !selector.includes('#m-inventory'))
    .filter(selector => { const names = selector.match(/[.#][a-z][\w-]*/gi) ?? []; return names.length > 0 && names.every(inUse); }).map(selector => `${file}: ${selector}`));
  expect(shown).toEqual([]);
});

const LATE_FILES = import.meta.glob<Record<string, Record<string, unknown>>>('../../../src/i18n/lang/*/late.ts', { eager: true });
const ADMIN_FILES = import.meta.glob<Record<string, Record<string, unknown>>>('../../../src/i18n/lang/*/admin.ts', { eager: true });
const START_TEXTS = import.meta.glob<Record<string, Record<string, unknown>>>('../../../src/i18n/lang/*/start.ts', { eager: true });
const table = (modules: typeof LATE_FILES, lang: string): Record<string, unknown> => {
  const module = Object.entries(modules).find(([path]) => path.includes(`/lang/${lang}/`))?.[1];
  return module ? Object.values(module)[0] : {};
};

describe('texts of the late screens', () => {
  const late = Object.keys(table(LATE_FILES, 'de')), admin = Object.keys(table(ADMIN_FILES, 'de'));

  it('has the same late keys in every language, none of them in the start part too', async () => {
    const { LANGS } = await import('../../../src/i18n');
    expect(late.length).toBeGreaterThan(400);
    for (const lang of LANGS) {
      expect(Object.keys(table(LATE_FILES, lang)).sort(), lang).toEqual([...late].sort());
      expect(late.filter(key => key in table(START_TEXTS, lang)), lang).toEqual([]);
    }
  });

  // Only admins see them, so they must not fill the late part, which every player loads (#3129).
  it('keeps the admin texts in a part of their own, the same keys in every language', async () => {
    const { LANGS } = await import('../../../src/i18n');
    expect(admin.length).toBeGreaterThan(200);
    for (const lang of LANGS) {
      expect(Object.keys(table(ADMIN_FILES, lang)).sort(), lang).toEqual([...admin].sort());
      expect(admin.filter(key => key in table(START_TEXTS, lang) || key in table(LATE_FILES, lang)), lang).toEqual([]);
    }
    // The settings row that opens the screen shows its name, before the admin texts are there.
    expect(late.filter(key => key.startsWith('admin.'))).toEqual(['admin.title']);
  });

  it('lets only the admin screens show an admin text', () => {
    expect([...NO_ADMIN.keys()].filter(file => file.startsWith('src/ui/screens/')).length).toBeGreaterThan(40);
    expect([...NO_ADMIN.keys()].filter(file => ADMIN_SCREENS.test(file))).toEqual([]);
    const keys = new Set(admin), found: string[] = [];
    for (const [file, text] of [...NO_ADMIN, ['index.html', readFileSync(join(ROOT, 'index.html'), 'utf8')] as const]) {
      if (file === 'src/ui/text-keys.ts') continue;   // its builders are checked by their users
      for (const [, key] of text.matchAll(/['"`](admin\.[\w.-]+)['"`]/g)) if (keys.has(key)) found.push(`${file}: ${key}`);
      if (/['"`]admin\.(?:[\w-]+\.)*[\w-]*(?:\$\{|['"`]\s*\+)/.test(text)) found.push(`${file}: builds an admin key`);
      if (new RegExp(`\\b(${ADMIN_KEYS.join('|')})\\b`).test(text)) found.push(`${file}: builds admin keys`);
    }
    expect(found).toEqual([]);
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
      'quests.allDone', 'quests.claimCount', 'quests.openCount', 'quests.pending', 'quests.refused.ended', 'quests.refused.other', 'quests.refused.profile', 'quests.refused.unfinished', 'quests.title',
      'referral.offer.accept', 'referral.offer.body', 'referral.offer.bodyNameless', 'referral.offer.decline', 'referral.offer.title', 'referral.toast', 'referral.toastSub',
      'screens.ach.claimedTitle', 'screens.ach.markLocked', 'screens.ach.rewardReady', 'screens.ach.secretUnlocked',
    ]);
    expect(extra(table(LATE_FILES, 'de')).length).toBeGreaterThan(270);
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

  it('knows every builder of a late key', () => {
    const source = readFileSync(join(ROOT, 'src/ui/text-keys.ts'), 'utf8'), BUILDER = /^export (?:const (\w+) = |function (\w+))\(/;
    const builders = source.split(/^(?=export )/m).filter(part => BUILDER.test(part) && [...part.matchAll(/`([\w.]+\.)\$\{/g)].some(([, prefix]) => [...late, ...admin].some(key => key.startsWith(prefix))));
    expect(builders.map(part => BUILDER.exec(part)?.slice(1).find(Boolean)).sort()).toEqual([...GOAL_KEYS, ...ADMIN_KEYS, ...ITEM_KEYS].sort());
  });

  /** Code that waits, code that does not, and one sample per way to read a goal or achievement text (#3127). */
  const SAMPLE = `
    import { ACH } from '../data/achievements';
    import { withLateTexts } from '../i18n';
    import type { AchievementUnlock } from '../profile/achievements';
    import { questGoalKey, questHelpKey } from './text-keys';
    export const goal = () => questGoalKey('play');
    export const help = () => ['play' as const].map(questHelpKey);
    export const named = () => ACH[0].name;
    export const taken = () => ACH.map(({ name }) => name);
    export const titled = () => ACH[0].tiers[0][1];
    export const toast = (u: AchievementUnlock) => u.title + u.sub;
    export const waits = (show: (s: string) => void) => withLateTexts(() => { show(ACH[0].name + questGoalKey('play')); }, () => { show(ACH[1].name); });
    export const counts = (p: { name: string }) => p.name + ACH[0].thresholds.length;
  `;
  const SAMPLE_FILE = 'src/ui/late-text-sample.ts';
  /** Files without a wait that may read the name or a tier title of an achievement, and why the start never shows it too early. */
  const MAY_READ: Readonly<Record<string, string>> = {
    'src/profile/achievements.ts': 'title and sub of an unlock are getters; whoever reads them is checked here',
    'src/app/profile-service.ts': 'names the achievement in the toast of its claim button, which stands on the Goals screen only',
  };

  it('lets no code without a wait build the key of a goal or read the name or a tier title of an achievement', () => {
    const reads = lateReads([SAMPLE_FILE, ...NO_WAIT.keys()], { [SAMPLE_FILE]: SAMPLE });
    const inSample = (r: string): boolean => r.startsWith(SAMPLE_FILE);
    expect(reads.filter(inSample).map(r => r.slice(SAMPLE_FILE.length + 1))).toEqual([
      '6 questGoalKey', '7 questHelpKey', '8 AchievementDef.name', '9 AchievementDef.name', '10 AchievementDef.tiers',
      '11 AchievementUnlock.title', '11 AchievementUnlock.sub', '12 AchievementDef.name',
    ]);
    const files = (list: readonly string[]): string[] => [...new Set(list.map(r => r.split(':')[0]))];
    const real = reads.filter(r => !inSample(r)), allowed = (r: string): boolean => r.split(':')[0] in MAY_READ && r.includes(' Achievement');
    expect(real.filter(r => !allowed(r))).toEqual([]);
    expect(files(real.filter(allowed)).sort(), 'no longer needed').toEqual(Object.keys(MAY_READ).sort());
  }, 60_000);

  // A late key on the first screen would show its name until the late part is there.
  it('holds no text the start, or later code that is no late screen, can show', () => {
    for (const file of LATER) expect(START.has(file), file).toBe(false);
    expect(NO_WAIT.size).toBeGreaterThan(START.size + LATER.length);
    expect(late.length).toBeGreaterThan(0);
    const keys = new Set([...late, ...admin]), found: string[] = [];
    for (const [file, text] of [...NO_WAIT, ['index.html', readFileSync(join(ROOT, 'index.html'), 'utf8')] as const]) {
      if (file.startsWith('src/i18n/lang/')) continue;
      for (const [, key] of text.matchAll(/['"`]([a-z][\w-]*(?:\.[\w-]+)+)['"`]/gi)) if (keys.has(key)) found.push(`${file}: ${key}`);
      // `cosmetic-tiles` names the season on wardrobe tiles only.
      if (file !== 'src/ui/text-keys.ts' && file !== 'src/ui/cosmetic-tiles.ts' && /\b(seasonKey|seasonNameKey)\(/.test(text)) found.push(`${file}: builds the late keys of the theme weeks`);
      if (file === 'src/ui/text-keys.ts') continue;   // its builders are checked by their users, here and below
      // It defines the getters; their readers are checked below (#3127).
      if (file === 'src/data/achievements.ts') continue;
      for (const [, prefix] of text.matchAll(/['"`]([a-z][\w-]*(?:\.[\w-]+)*\.[\w-]*)(?:\$\{|['"`]\s*\+)/gi)) {
        const hit = [...keys].find(key => key.startsWith(prefix));
        if (hit) found.push(`${file}: ${prefix}… reaches ${hit}`);
      }
      if (new RegExp(`\\b(${ADMIN_KEYS.join('|')})\\b`).test(text)) found.push(`${file}: builds admin keys`);
      const name = new RegExp(`\\b(${ITEM_KEYS.join('|')}|itemLabel|variantName)\\b`).exec(text)?.[1];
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

describe('loading the admin part', () => {
  const ADMIN_KEY = 'admin.tab.accounts' as never, LATE_KEY = 'screens.credits.tribute' as never;
  const FR_ADMIN = '../../../src/i18n/lang/fr/admin', FR_ADMIN_TEXT = table(ADMIN_FILES, 'fr')[ADMIN_KEY];
  const fresh = async () => { vi.resetModules(); return import('../../../src/i18n'); };
  beforeEach(() => { vi.resetModules(); vi.doUnmock(FR_ADMIN); });

  it('stays away until an admin screen asks for it, also when the late texts are there', async () => {
    const i18n = await fresh();
    await i18n.loadLang('fr'); i18n.setLang('fr'); await i18n.loadLateTexts();
    expect(i18n.t(LATE_KEY)).not.toBe(LATE_KEY);
    expect(i18n.t(ADMIN_KEY)).toBe(ADMIN_KEY);
    await i18n.loadAdminTexts();
    expect(i18n.t(ADMIN_KEY)).toBe(FR_ADMIN_TEXT);
  });

  it('comes along with a language chosen later, and a switch without it is refused', async () => {
    const i18n = await fresh();
    const { createSetLanguage } = await import('../../../src/app/language');
    await i18n.loadLang('de'); i18n.setLang('de'); await i18n.loadAdminTexts();
    let fail = true;
    vi.doMock(FR_ADMIN, async () => { if (fail) throw new Error('offline'); return vi.importActual(FR_ADMIN); });
    const choose = createSetLanguage({ session: { lang: 'de' }, saveSettings: async () => {} });
    expect(await choose('fr')).toBe(false);
    expect(i18n.t(ADMIN_KEY)).toBe(table(ADMIN_FILES, 'de')[ADMIN_KEY]);
    fail = false;
    const shown: string[] = [];
    i18n.onLangChange(() => { shown.push(i18n.t(ADMIN_KEY)); });
    expect(await choose('fr')).toBe(true);
    expect(shown).toEqual([FR_ADMIN_TEXT]);
  });

  // The address opens the admin screen in the language of the browser; the stored language comes later in the boot, with its start part alone.
  it('comes for the stored language too when the address asked for it, before the menu shows', async () => {
    const i18n = await fresh();
    const { applyLanguage } = await import('../../../src/app/language');
    await i18n.loadLang('en'); i18n.setLang('en');
    await Promise.all([i18n.loadLateTexts(), i18n.loadAdminTexts()]);
    const shown: string[] = [];
    i18n.onLangChange(() => { shown.push(i18n.t(ADMIN_KEY)); });
    await applyLanguage('fr', 'en');
    await i18n.lateTextsSettled();
    expect(i18n.t(ADMIN_KEY)).toBe(FR_ADMIN_TEXT);
    await vi.waitFor(() => expect(shown.at(-1)).toBe(FR_ADMIN_TEXT));   // the mounted screen is drawn again
  });
});
