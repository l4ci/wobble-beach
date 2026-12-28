import { ICON_GLYPH_GROUPS } from '../../src/config/icon-groups.ts';
export { ICON_GLYPH_GROUPS };
import { COSMETICS, type CosmeticRecord } from '../../src/data/cosmetic-records.ts';
import { BALL_IDS } from '../../src/config/balls';
import { ACH } from '../../src/data/achievements';
import { COLOR_NAMES, FREE_COLORS, HAIR_TINTS as HAIR_TINT_TABLE, PATTERN_IDS } from '../../src/data/colors';
import { COUNTRY_CODES } from '../../src/data/countries';
import { ITEMS as ITEM_DEFS, ITEM_SLOT_ORDER } from '../../src/data/items';
import { THEME_WEEK_IDS } from '../../src/config/sky';
import { OPEN_WEEKS, THEME_WEEKS } from '../../src/data/theme-weeks';
import { INPUT_ORDER } from '../../src/profile/input-selection';
import { STAT_ICON_IDS } from '../../src/config/icon-ids';
import { QUEST_ICONS } from '../../src/render/icons/quest-registry';
import type { Obligation } from './types';
export { QUEST_HELP_KINDS } from './quest-contract';

/**
 * The live registries the catalog enumerates, read from src/ (#1986): the vitest suites and the browser load src/
 * directly, and `pnpm check:ui-library` loads this file through Vite's SSR loader. No list here is a hand-kept copy.
 */
export const recordsOf = <K extends CosmeticRecord['kind']>(...kinds: K[]): Extract<CosmeticRecord, { kind: K }>[] =>
  COSMETICS.filter((r): r is Extract<CosmeticRecord, { kind: K }> => (kinds as string[]).includes(r.kind));
export const COLORS: readonly string[] = COLOR_NAMES;
export const BALLS: readonly string[] = BALL_IDS;
export const HAIR_TINTS: readonly string[] = Object.keys(HAIR_TINT_TABLE);
export const ITEMS: readonly string[] = ITEM_DEFS.map(item => item.id);
export const SLOTS: readonly string[] = ITEM_SLOT_ORDER;
export const COUNTRIES: readonly string[] = COUNTRY_CODES;
export const ACHIEVEMENTS: readonly string[] = ACH.map(a => a.id);
/** Body patterns (#1273): one `canvas-patterns` state each. */
export { PATTERN_IDS };
/** Colours owned from the start; every other colour is a locked, priced colour swatch. */
export const FREE_COLOR_NAMES: readonly string[] = FREE_COLORS;
/** Seasonal colours (#1236) stay hidden in the wardrobe until owned, so their tile never shows a price. */
export const SEASONAL_COLOR_NAMES: readonly string[] = COLOR_NAMES.filter(name => COSMETICS.some(record => record.id === `color:${name}` && record.season !== undefined));
/** The `wardrobe-colors` state of a colour: owned from the start, a locked tile with its price, or seasonal (absent while unowned). */
export const colorTierState = (name: string): string =>
  FREE_COLOR_NAMES.includes(name) ? `free:${name}` : SEASONAL_COLOR_NAMES.includes(name) ? `seasonal:${name}` : `price:${name}`;
export const DEVICES: readonly string[] = INPUT_ORDER;

/** The case `quests-icons` declares one state per quest icon name. */
export const QUEST_ICON_NAMES = Object.keys(QUEST_ICONS) as (keyof typeof QUEST_ICONS)[];
export const STAT_ICON_NAMES = STAT_ICON_IDS.map(id => id.slice('stat:'.length));
export const ICON_SHEET_SURFACES = ['sand', 'day'].flatMap(surface => [16, 24, 32].map(size => `${surface}-${size}`)).concat(['sand', 'day'].flatMap(surface => [16, 24, 32].map(size => `flags-${surface}-${size}`)));
export const ICON_SHEET_STATES = [...ICON_SHEET_SURFACES, ...Object.entries(ICON_GLYPH_GROUPS).flatMap(([group, names]) => names.map(name => `${group}:${name}`))];
/** Path prefixes and shared component files the group obligation lists name their sources with. */
export const U = 'src/ui/screens/', C = 'src/ui/components/';
export const chip = `${C}chips.ts`, tip = `${C}help-tip.ts`;
export const BINDING_STATES = ['default', 'arrows', 'pad-connected', 'pad-disconnected', 'pad-nonstandard', 'capture-key', 'capture-pad', 'conflict', 'conflict-multi', 'reserved', 'reset-confirm', 'not-saved', 'keyboard-focus', 'pad-focus'] as const;
/** One reviewed occurrence: candidate id (relative to its file) -> family -> required states -> cases that show them. */
export const at = (file: string, id: string, family: string, states: readonly string[], cases: readonly string[]): Obligation =>
  ({ key: `${file}#${id}`, family, states, cases });
/** Registry members map one-to-one onto the same-named state of their registry case. */
export const members = (file: string, ids: readonly string[], names: readonly string[], family: string, kase: string): Obligation[] =>
  names.flatMap(name => ids.map(id => at(file, id.replace('*', name), family, [name], [kase])));
/** Members of a state domain map one-to-one onto the same-named state of one case. */
export const same = (file: string, domain: string, names: readonly string[], family: string, kase: string): Obligation[] => names.map(n => at(file, `state:${domain}.${n}`, family, [n], [kase]));
const exclusion = (key: string, reason: string): Obligation => ({ key, states: [], cases: [], exclusion: { reason } });

/**
 * Reviewed source -> family occurrence -> state -> case mappings that belong to no single case group: occurrences whose
 * cases span several groups, and exclusions. An occurrence shown by the cases of one group lives in the `obligations`
 * export of that group's `cases/<group>.decl.ts` (#1985); tests/unit/ui-library/case-declarations.test.ts keeps it there.
 * Everything mapped nowhere is a visible `unmapped-candidate` gap; nothing is bulk-excluded.
 */
export const obligations: readonly Obligation[] = [
  // The same Standard/Custom controls serve room creation and friend challenges.
  ...['ui-module', 'control:button.chip', 'control:button.chip@2'].map(id =>
    at(`${C}rule-controls.ts`, id, 'shared room rule controls', ['default', 'custom-rules', 'rules-standard', 'rules-custom'], ['online-lobby', 'friend-challenge'])),
  exclusion(`${C}sole-profile-save.ts#ui-module`, 'Account-save selection coordinator with no markup, styles or rendered output; its callers own the account/onboarding views.'),
  at(`${C}participant-mark.ts`, 'ui-module', 'component module', ['found-host', 'bot'], ['online-status-views', 'setup-bot']),
  at(chip, 'control:create:button@mkChip', 'button chip', ['normal', 'difficulty-0', 'difficulty-1', 'difficulty-2'], ['chips-basic', 'weekly-event-supported']),
  at(`${C}online-card.ts`, 'state:RankedStart.search', 'ranked start rule', ['default', 'ranked-again'], ['online-card', 'online-end-ranked']),
  at(`${C}login-code.ts`, 'control:input.lc-input', 'sign-in code field', ['mail-sent', 'code-field', 'code-wrong', 'code-busy'], ['onboarding', 'account-code']),
  at(`${C}login-code.ts`, 'control:button~account.code.send', 'sign-in code button', ['mail-sent', 'code-field', 'code-busy'], ['onboarding', 'account-code']),
  // The close X is one shared template; each card screen's case shows it (#1112). It is the one Back control of every menu screen; `back-control` shows it alone with its interaction states (#2309).
  at(`${C}close-button.ts`, 'control:button.pclose', 'close X', ['default', 'hover', 'pressed', 'focus-keyboard', 'focus-pad', 'paused-participants', 'tilt-permission', 'from-menu', 'from-pause', 'close-x', 'close-to-pause', 'close', 'room-code'], ['credits', 'settings-default', 'settings-paused-participants', 'settings-tilt-permission', 'stats-origin', 'setup-bot', 'setup-paused', 'pause-actions', 'online-lobby', 'online-status-phases', 'back-control']),
  exclusion('src/ui/components/logo.ts#registry:SPIN.kick', 'Logo spin physics constant (kick impulse); changes motion speed only, no distinct visual state.'),
  exclusion('src/ui/components/logo.ts#registry:SPIN.max', 'Logo spin physics constant (angular speed cap); changes motion speed only, no distinct visual state.'),
  exclusion('src/ui/components/logo.ts#registry:SPIN.friction', 'Logo spin physics constant (damping); changes motion speed only, no distinct visual state.'),
  ...['menu', 'pause', 'play', 'lobby', 'direct'].map(from => exclusion(`src/ui/router.ts#registry:ORIGIN_HOME.${from}`, 'Card origin to home screen table read by the Back of stats, quests, leaderboard and online status (#1666); it only selects the home screen a direct-entry Back returns to. It has no markup: each home screen and each card is shown by its own case.')),
  ...['shown', 'covered', 'closed'].map(state => exclusion(`src/ui/contracts/leaderboard.ts#state:LeaderboardScreenState.${state}`, 'Where the open leaderboard screen is, read by the leaderboard service on every background reload (#1438); it only decides whether the reload runs, skips or ends. It has no markup: the screen renders the same view in every state.')),
  ...['menu', 'direct'].map(from => exclusion(`src/ui/contracts/actions.ts#state:LeaderboardFrom.${from}`, 'Opener remembered by the leaderboard screen; it only selects where Back returns (closeParent and the direct-entry fallback). The leaderboard markup is identical for every opener.')),
  ...['step1', 'step2', 'tour', 'card'].map(from => exclusion(`src/ui/contracts/actions.ts#state:ProfileFrom.${from}`, 'Opener recorded by showProfile(); it only selects the screen Close returns to and the leave side effects. The profile markup is identical for every opener.')),
  ...['menu', 'overlay'].map(group => exclusion(`src/ui/router.ts#state:ScreenGroup.${group}`, 'Router grouping that decides which sibling panel is hidden on show(); it has no markup, and every panel is covered by its own screen case.')),
  ...['5', '10', '15', '21', '25'].map(target => exclusion(`src/data/economy.ts#registry:SET_EXTRA_BY_TARGET.${target}`, 'Gold bonus per set target read by profile/economy.ts setExtraFor(); the UI renders only the computed award totals of the game-over screen, never this table.')),
  ...['cap:gold', 'wizard:gold', 'crown:gold'].map(id => exclusion(`src/data/level-rewards.ts#registry:LEGACY_MILESTONE_LEVELS.${id}`, 'Historical ownership threshold read only by storage/save-sanity.ts and the server economy fence; it retains old hats without rendering a level or granting a new reward. The current item levels are shown by registry-items; storage/save-sanity and server economy-fence tests cover the original ownership bounds.')),
  exclusion('src/data/economy.ts#registry:BOT_FACTOR.*computed', 'Gold multiplier per bot level read by profile/economy.ts; the UI renders only the computed award totals of the game-over screen, never this table.'),
  exclusion('src/config/sky.ts#registry:SEASON_IDS.*computed', 'Joins HOLIDAY_IDS and THEME_WEEK_IDS for the wire and save codecs; the members of both lists are mapped one by one.'),
  ...Object.keys(THEME_WEEKS).map(year => exclusion(`src/data/theme-weeks.ts#registry:THEME_WEEKS.${year}`, 'Calendar row: the Mondays of the theme weeks of one year. It has no markup; tests/unit/data/theme-weeks.test.ts checks every row.')),
  // An open week is shown by `wardrobe-theme-week` (cases/wardrobe.decl.ts); a week draws nothing until its ball and sets are in the game (`OPEN_WEEKS`).
  ...THEME_WEEK_IDS.filter(id => !OPEN_WEEKS.includes(id)).flatMap(id => ['state:ThemeWeekId', 'registry:THEME_WEEK_IDS'].map(domain => exclusion(`src/config/sky.ts#${domain}.${id}`, 'Dated theme week that is not open yet (OPEN_WEEKS in data/theme-weeks.ts): activeSeasons never returns it, so no screen shows it. It swaps no scenery (tests/unit/fx/scenery-plan.test.ts).'))),
  exclusion('src/ui/components/logo.ts#registry:SPIN.stop', 'Logo spin physics constant (rest threshold); changes motion speed only, no distinct visual state.'),
  ...['rarity', 'season', 'cosmeticSet', 'setCategory', 'inventoryCategory', 'headShape', 'itemPart', 'variant', 'ball', 'diff', 'setupSpeed', 'fxFlag', '*computed', 'relayState', 'connectFailure', 'visitMode', 'accountStatus', 'accountStatusHint', 'eventAction', 'questGoal', 'questHelp', 'questModifier']
    .map(name => exclusion(`src/ui/text-keys.ts#registry:TEXT_KEY_FAMILIES.${name}`, 'Test-only list of runtime-built text key families read by tests/unit/i18n/dynamic-keys.test.ts; it renders nothing, and each key is shown by the case of the screen that calls its builder.')),
];
