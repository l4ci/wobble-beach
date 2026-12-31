import { caseDeclaration, kase } from '../case-declaration.ts';
import { ACHIEVEMENTS, BALLS, COLORS, COUNTRIES, DEVICES, HAIR_TINTS, ITEMS, C, at, members, recordsOf } from '../obligations.ts';
import type { Obligation } from '../types.ts';
import { CAREER_OPPONENTS } from '../../../src/data/career.ts';
import { COSMETIC_SETS } from '../../../src/data/cosmetic-sets.ts';
import { COSMETICS, recordItemIds } from '../../../src/data/cosmetic-records.ts';

/** Stable group position in the catalog; new groups can append without editing a registry. */
export const order = 6;
export const caseDecls = [
  kase('registry-colors', ...COLORS),
  kase('registry-balls', ...BALLS),
  kase('registry-items', ...ITEMS, 'computed-producers', 'hair-tint:base', ...HAIR_TINTS.map(t => `hair-tint:${t}`)),
  kase('registry-sets', ...COSMETIC_SETS.map(set => set.id)),
  kase('registry-career', ...CAREER_OPPONENTS.map(o => o.id)),
  kase('registry-countries', ...COUNTRIES),
  kase('registry-achievements', ...ACHIEVEMENTS),
  kase('registry-devices', ...DEVICES)
];
export const decl = caseDeclaration(caseDecls);

const RECORDS = 'src/data/cosmetic-records.ts';
/** Source occurrence -> family -> required states -> cases of this group (#1985: one home per group). */
export const obligations: readonly Obligation[] = [
  ...ACHIEVEMENTS.map(id => at('src/render/icons/achievement-registry.ts', `registry:GLYPH_OF.${id}`, 'achievement drawing identity', [id], ['registry-achievements'])),
  at(`${C}device-icons.ts`, 'ui-module', 'component module', ['mouse'], ['registry-devices']),
  // COLORS and ColorName derive from PALETTES and an internal order list (#2260); PALETTES is the one scanned table.
  ...members('src/data/colors.ts', ['registry:PALETTES.*'], COLORS, 'colour', 'registry-colors'),
  ...members('src/config/balls.ts', ['registry:BALL_IDS.*'], BALLS, 'ball', 'registry-balls'),
  ...members('packages/shared/src/protocol/countries.ts', ['registry:BOARD_COUNTRIES.*'], COUNTRIES, 'country', 'registry-countries'),
  ...members('src/data/achievements.ts', ['registry:ACH.*'], ACHIEVEMENTS, 'achievement', 'registry-achievements'),
  // The text-free tier table under ACH (#1409, shared with the server): same ids, same case.
  ...members('src/data/achievement-tiers.ts', ['registry:ACH_TIERS.*'], ACHIEVEMENTS, 'achievement tier', 'registry-achievements'),
  at('src/data/achievement-tiers.ts', 'registry:SETS_STEPS.*computed', 'steps of the complete sets', ['sets'], ['registry-achievements']),
  ...members('src/profile/input-selection.ts', ['registry:INPUT_ORDER.*'], DEVICES, 'input device', 'registry-devices'),
  // ITEMS/FREE_ITEMS are literal heads plus flatMap/spread producers: literals map by id, producers by the runtime-enumerated list.
  // One record per cosmetic (#1431): each maps to the registry states of the items it stands for, so a new record needs no line here.
  ...COSMETICS.map(r => r.kind === 'ball' ? at(RECORDS, `registry:COSMETICS.${r.id}`, 'ball', [r.id], ['registry-balls'])
    : r.kind === 'color' ? at(RECORDS, `registry:COSMETICS.${r.id}`, 'colour', [r.id.slice('color:'.length)], ['registry-colors'])
      : at(RECORDS, `registry:COSMETICS.${r.id}`, 'item', recordItemIds(r), ['registry-items'])),
  ...[...new Set(recordsOf('part', 'variant').flatMap(r => (r.tints ? [r.tints] : [])))].map(table =>
    at(RECORDS, `state:TintTable.${table}`, 'variant tint table', recordsOf('part', 'variant').filter(r => r.tints === table).flatMap(recordItemIds).filter(id => id.includes(':')), ['registry-items'])),
  ...([[5, 'headband:gold'], [15, 'cap:gold'], [25, 'wizard:gold'], [35, 'crown:gold']] as const).map(([lvl, id]) => at('src/data/level-rewards.ts', `registry:MILESTONE_ITEMS.${lvl}`, 'item', [id], ['registry-items'])),
  at('src/data/items.ts', 'registry:ITEMS.*computed', 'item producer', ['computed-producers'], ['registry-items']),
  // The release table only feeds the Featured "Just arrived" section (#1061).
  at('src/data/items.ts', 'registry:FREE_ITEMS.bumps', 'item', ['bumps'], ['registry-items']),
  at('src/data/items.ts', 'registry:FREE_ITEMS.*computed', 'item producer', ['computed-producers'], ['registry-items']),
  // Hair tint variants shared by hair and moustache items (colors.ts): shown as registry-items tint states.
  ...['fill', 'edge'].map(k => at('src/data/colors.ts', `registry:HAIR_BASE.${k}`, 'hair tint', ['hair-tint:base'], ['registry-items'])),
  ...HAIR_TINTS.map(tint => at('src/data/colors.ts', `registry:HAIR_TINTS.${tint}`, 'hair tint', [`hair-tint:${tint}`], ['registry-items'])),
  at(`${C}achievement-icons.ts`, 'ui-module', 'achievement glyphs', [...ACHIEVEMENTS], ['registry-achievements']),
  at('src/ui/labels.ts', 'registry:DEV_LABEL.wasd', 'device label', ['wasd'], ['registry-devices']),
  at('src/ui/labels.ts', 'registry:DEV_LABEL.arrows', 'device label', ['arrows'], ['registry-devices']),
];
