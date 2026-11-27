import { loadCaseCatalog } from '../../../tools/ui-library/case-declarations';
const { caseDecls, obligations } = await loadCaseCatalog();
import { describe, expect, it } from 'vitest';
import { discover, SOURCE_ROOTS } from '../../../tools/ui-library/discover';
import { evaluateCoverage } from '../../../tools/ui-library/reconcile';
import { scanCandidates } from '../../../tools/ui-library/scan';
import { ACHIEVEMENTS, BALLS, COLORS, COUNTRIES, PATTERN_IDS, DEVICES, FREE_COLOR_NAMES, HAIR_TINTS, ITEMS, SLOTS } from '../../../tools/ui-library/obligations';
import { REGISTRY_CASES, REQUIRED_CASES } from '../../ui-library/t3-contract';
import { COLOR_NAMES, FREE_COLORS, HAIR_TINTS as LIVE_HAIR_TINTS, PATTERN_IDS as LIVE_PATTERN_IDS } from '../../../src/data/colors';
import { BALL_IDS } from '../../../src/data/balls';
import { ITEMS as ITEMS_RUNTIME, ITEM_SLOT_ORDER } from '../../../src/data/items';
import { COUNTRY_CODES } from '../../../src/data/countries';
import { ACH } from '../../../src/data/achievements';
import { INPUT_ORDER } from '../../../src/profile/input-selection';

const statesOf = (id: string) => caseDecls.find(c => c.id === id)?.states ?? [];

describe('Registry scanner reads real registry shapes and flags computed producers', () => {
  const file = 'src/data/demo.ts';
  const keys = (text: string) => scanCandidates(file, text).map(c => c.key).sort();
  it('lists members of an array of tuples by their first element', () => {
    expect(keys(`export const FLAGS: readonly (readonly [string, string])[] = [['DE', 'a'], ['AT', 'b']];`))
      .toEqual([`${file}#registry:FLAGS.AT`, `${file}#registry:FLAGS.DE`]);
  });
  it('lists members built by a helper call with a literal id and by object literals with an id', () => {
    expect(keys(`const def = (id: string) => id;\nexport const ACH = [def('games'), def('wins')];\nexport const ITEMS = [{ id: 'bumps', price: 0 }];`))
      .toEqual([`${file}#registry:ACH.games`, `${file}#registry:ACH.wins`, `${file}#registry:ITEMS.bumps`]);
  });
  it('marks a spread or mapped producer as an explicit computed candidate instead of silently skipping it', () => {
    expect(keys(`export const ITEMS = [{ id: 'bumps', price: 0 }, ...['cap', 'hat'].flatMap(p => [{ id: p, price: 1 }])];`))
      .toEqual([`${file}#registry:ITEMS.*computed`, `${file}#registry:ITEMS.bumps`]);
  });
});

describe('Scanner keeps look-alike controls distinct', () => {
  const file = 'src/ui/screens/demo.ts';
  it('identifies anonymous controls by data attribute, i18n key, then ordinal', () => {
    const text = 'const T = `<button data-mode="bot"></button><button data-i18n="menu.back"></button><button class="x"></button><button class="x"></button>`;';
    expect(scanCandidates(file, text).map(c => c.key).sort()).toEqual([
      `${file}#control:button.x`, `${file}#control:button.x@2`, `${file}#control:button[data-mode=bot]`, `${file}#control:button~menu.back`,
    ]);
  });
});

describe('Discovery roots', () => {
  it('cover the data and config registries and the input-order registry the setup screens enumerate', () => {
    for (const root of ['src/data', 'src/config/balls.ts', 'src/profile/input-selection.ts']) expect(SOURCE_ROOTS, root).toContain(root);
  });
});

describe('Menu, profile and registry owners are mapped source -> family -> state -> case with no gaps', () => {
  const owners = [
    'src/ui/screens/main-menu.ts', 'src/ui/screens/mode-select.ts', 'src/ui/screens/match-setup.ts', 'src/ui/screens/tournament-setup.ts',
    'src/ui/screens/onboarding.ts', 'src/ui/screens/profile.ts', 'src/ui/screens/stats.ts', 'src/ui/components/confirm.ts', 'src/ui/screens/settings.ts', 'src/ui/screens/credits.ts',
    'src/ui/screens/inventory.ts', 'src/ui/screens/shop.ts', 'src/ui/components/input-selection.ts', 'src/ui/components/slot.ts',
    'src/ui/components/logo.ts', 'src/data/colors.ts', 'src/data/items.ts', 'src/data/countries.ts', 'src/data/achievements.ts',
    'src/config/balls.ts', 'src/profile/input-selection.ts',
  ];
  const candidates = discover(process.cwd(), scanCandidates);
  const report = evaluateCoverage({ candidates, obligations, cases: caseDecls });
  it.each(owners)('%s is scanned and has no open static gap', owner => {
    expect(candidates.some(c => c.file === owner), 'owner produces candidates').toBe(true);
    const open = report.gaps.filter(g => g.key.startsWith(`${owner}#`));
    expect(open.map(g => `${g.kind} ${g.key}`)).toEqual([]);
  });
  it('actually discovers candidates in every owner file (a silent scan miss cannot pass)', () => {
    for (const owner of owners) expect(candidates.some(c => c.file === owner), owner).toBe(true);
  });
  it('has no stale obligation anywhere', () => {
    expect(report.gaps.filter(g => g.kind === 'stale-obligation')).toEqual([]);
  });
});

describe('Menu and profile cases declare the named screen states', () => {
  it.each(Object.entries(REQUIRED_CASES))('%s', (id, required) => {
    expect(caseDecls.find(c => c.id === id), `case ${id} is declared`).toBeDefined();
    expect(statesOf(id)).toEqual(expect.arrayContaining([...required]));
  });
});

describe('Registry selectors enumerate every live member (computed producers included)', () => {
  const live: Record<(typeof REGISTRY_CASES)[number], readonly string[]> = {
    'registry-colors': COLOR_NAMES, 'registry-balls': BALL_IDS, 'registry-items': ITEMS_RUNTIME.map(i => i.id),
    'registry-countries': [...COUNTRY_CODES], 'registry-achievements': ACH.map(a => a.id), 'registry-devices': INPUT_ORDER,
  };
  it.each(REGISTRY_CASES)('%s declares one state per member', id => {
    expect(live[id].length).toBeGreaterThan(0);
    expect(statesOf(id)).toEqual(expect.arrayContaining([...live[id]]));
    expect(new Set(statesOf(id)).size, 'no duplicate or invented state').toBe(statesOf(id).length);
  });
  it('wardrobe colour tiers declare one state per colour, free or priced', () => {
    expect(statesOf('wardrobe-colors')).toEqual(COLOR_NAMES.map(name => (FREE_COLORS.includes(name) ? `free:${name}` : `price:${name}`)));
  });
  it('wardrobe categories cover every item slot plus balls', () => {
    expect(statesOf('wardrobe-categories')).toEqual(expect.arrayContaining([...ITEM_SLOT_ORDER, 'ball']));
  });
});

describe('committed registry snapshot (used by the Node checker) equals the live registries', () => {
  it.each([
    ['colours', COLORS, COLOR_NAMES], ['balls', BALLS, BALL_IDS], ['items', ITEMS, ITEMS_LIVE()], ['slots', SLOTS, ITEM_SLOT_ORDER],
    ['countries', COUNTRIES, [...COUNTRY_CODES]], ['achievements', ACHIEVEMENTS, ACH.map(a => a.id)],
    ['devices', DEVICES, INPUT_ORDER], ['free colours', FREE_COLOR_NAMES, FREE_COLORS], ['pattern ids', PATTERN_IDS, LIVE_PATTERN_IDS], ['hair tints', HAIR_TINTS, Object.keys(LIVE_HAIR_TINTS)],
  ] as const)('%s', (_name, snapshot, live) => { expect([...snapshot]).toEqual([...live]); });
});
function ITEMS_LIVE(): string[] { return ITEMS_RUNTIME.map(item => item.id); }
