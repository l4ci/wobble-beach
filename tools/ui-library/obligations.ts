import { ICON_GLYPH_GROUPS } from '../../src/config/icon-groups.ts';
export { ICON_GLYPH_GROUPS };
import { COSMETICS, recordItemIds, type CosmeticRecord } from '../../src/data/cosmetic-records.ts';
import { MILESTONE_ITEMS } from '../../src/data/level-rewards.ts';
import type { Obligation } from './types';

/**
 * Lists of the live registries the catalog enumerates (colours, balls, items, item slots, countries, achievements,
 * input devices). Node scripts cannot import most of src/ (extensionless specifiers), so the other lists are committed
 * snapshots, and tests/unit/ui-library/t3-contract.test.ts compares every list with the live registry.
 * Cosmetics, icon groups and news posts come from Node-compatible production leaves instead of a snapshot: colours, balls
 * and items in catalogue order from their records (`src/data/cosmetic-records.ts`, #1431), posts from `src/data/news.ts`
 * (#1675, imported by `cases/screens.decl.ts`).
 */
export const recordsOf = <K extends CosmeticRecord['kind']>(...kinds: K[]): Extract<CosmeticRecord, { kind: K }>[] =>
  COSMETICS.filter((r): r is Extract<CosmeticRecord, { kind: K }> => (kinds as string[]).includes(r.kind));
export const COLORS: readonly string[] = recordsOf('color').map(r => r.id.slice('color:'.length));
export const BALLS: readonly string[] = recordsOf('ball').map(r => r.id);
export const HAIR_TINTS: readonly string[] = ['schwarz', 'blond', 'rot', 'grau', 'blau', 'rosa'];
export const ITEMS: readonly string[] = [...recordsOf('part', 'variant').flatMap(recordItemIds), ...Object.values(MILESTONE_ITEMS)];
export const SLOTS: readonly string[] = ['headShape', 'hair', 'head-top', 'eyes', 'eye-line', 'mouth', 'neck', 'body'];
export const COUNTRIES: readonly string[] = ['DE', 'AT', 'CH', 'NL', 'BE', 'FR', 'IT', 'ES', 'PT', 'GB', 'IE', 'DK', 'SE', 'NO', 'FI', 'PL', 'CZ', 'HU', 'GR', 'TR', 'UA', 'US', 'CA', 'MX', 'BR', 'AR', 'JP', 'KR', 'CN', 'IN', 'AU', 'NZ', 'ZA', 'XX'];
export const ACHIEVEMENTS: readonly string[] = ['games', 'wins', 'points', 'touches', 'smashes', 'smashgame', 'rally', 'streak', 'bothard', 'shutouts', 'comebacks', 'turbo', 'bo3', 'clean', 'tours', 'reactions', 'replays', 'onlinewins', 'goldearned', 'wardrobe', 'sets', 'invites', 'rematch', 'houserules', 'newsreader', 'sun', 'logoball', 'turtle', 'fish', 'post', 'deadball', 'owl', 'zero', 'credits', 'polyglot', 'time', 'screensaver'];
/** Colours owned from the start (FREE_COLORS); every other colour is a locked, priced colour swatch. */
/** Body patterns (#1273), as `PATTERN_IDS` in data/colors.ts: one `canvas-patterns` state each. */
export const PATTERN_IDS: readonly string[] = [
  'sunset',
  'camouflage',
  'zebra',
  'leopard',
  'pastelrainbow',
  'giraffe',
  'cow',
  'tiger',
  'dalmatian',
  'frog',
  'confetti',
  'heart',
  'clover',
  'easteregg',
  'skeleton',
  'zombie',
  'gingerbread',
  'frostedice',
];
export const FREE_COLOR_NAMES: readonly string[] = ['Rot', 'Blau', 'Grün', 'Gelb', 'Orange'];
export const DEVICES: readonly string[] = ['mouse', 'wasd', 'arrows', 'gamepad', 'touch', 'tilt'];


/** Mirrors QUEST_ICONS in src/ui/components/quest-icons.ts; the case `quests-icons` declares one state per name. */
export const QUEST_ICON_NAMES = ['matches', 'points', 'touches', 'wins', 'sets', 'smashes', 'dates', 'colors', 'levels', 'fallback'] as const;
export const STAT_ICON_NAMES = ['net', 'ball', 'shield', 'glass', 'games', 'wins', 'losses', 'rate', 'streak', 'points', 'touches', 'smash', 'fault', 'rally', 'bot', 'bracket', 'clock', 'coin'] as const;
export const STAT_NAMES = ['games', 'wins', 'losses', 'streak', 'winRate', 'points', 'touches', 'smashes', 'faults', 'rally', 'botWins', 'tournaments', 'time', 'gold'] as const;
export const STAT_GROUP_NAMES = ['match', 'play', 'foe', 'time'] as const;
export const ICON_SHEET_SURFACES = ['sand', 'day', 'night'].flatMap(surface => [16, 24, 32].map(size => `${surface}-${size}`)).concat(['sand', 'day', 'night'].flatMap(surface => [16, 24, 32].map(size => `flags-${surface}-${size}`)));
export const ICON_SHEET_STATES = ['night-panel', 'night-text', 'night-chip', ...ICON_SHEET_SURFACES, ...Object.entries(ICON_GLYPH_GROUPS).flatMap(([group, names]) => names.map(name => `${group}:${name}`))];
/** Path prefixes and shared component files the group obligation lists name their sources with. */
export const U = 'src/ui/screens/', C = 'src/ui/components/';
export const chip = `${C}chips.ts`, tip = `${C}help-tip.ts`;
/** Mirrors QUEST_HELP_KINDS in quest-contract.ts (Node scripts cannot import it); the case ids are `quests-help-<kind>`. */
export const QUEST_HELP_KINDS = ['standard', 'bot', 'custom', 'completed', 'event'] as const;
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
  exclusion(`${C}sole-profile-save.ts#ui-module`, 'Account-save selection coordinator with no markup, styles or rendered output; its callers own the account/onboarding views.'),
  at(`${C}participant-mark.ts`, 'ui-module', 'component module', ['found-host', 'bot'], ['online-status-views', 'setup-bot']),
  at(chip, 'control:create:button@mkChip', 'button chip', ['normal', 'difficulty-0', 'difficulty-1', 'difficulty-2'], ['chips-basic', 'weekly-event-supported']),
  at(`${C}online-card.ts`, 'state:RankedStart.search', 'ranked start rule', ['default', 'ranked-again'], ['online-card', 'online-end-ranked']),
  exclusion(`${U}match-setup.ts#control:button#m-main`, 'Always `hidden` in the markup and no source ever unhides it; only its click handler exists, so it renders nothing.'),
  exclusion(`${U}match-setup.ts#control:button#m-resume`, 'Always `hidden` in the markup and no source ever unhides it; paused resume is the primary #m-play button.'),
  at(`${C}login-code.ts`, 'control:input.lc-input', 'sign-in code field', ['mail-sent', 'code-field', 'code-wrong', 'code-busy'], ['onboarding', 'account-code']),
  at(`${C}login-code.ts`, 'control:button~account.code.send', 'sign-in code button', ['mail-sent', 'code-field', 'code-busy'], ['onboarding', 'account-code']),
  // The close X is one shared template; each card screen's case shows it (#1112).
  at(`${C}close-button.ts`, 'control:button~ ', 'close X', ['default', 'paused-participants', 'tilt-permission', 'from-menu', 'from-pause', 'close-x', 'close-to-pause', 'close', 'room-code'], ['credits', 'settings-default', 'settings-paused-participants', 'settings-tilt-permission', 'stats-origin', 'setup-bot', 'setup-paused', 'pause-actions', 'online-lobby', 'online-status-phases']),
  exclusion('src/ui/components/logo.ts#registry:SPIN.kick', 'Logo spin physics constant (kick impulse); changes motion speed only, no distinct visual state.'),
  exclusion('src/ui/components/logo.ts#registry:SPIN.max', 'Logo spin physics constant (angular speed cap); changes motion speed only, no distinct visual state.'),
  exclusion('src/ui/components/logo.ts#registry:SPIN.friction', 'Logo spin physics constant (damping); changes motion speed only, no distinct visual state.'),
  ...['menu', 'pause', 'play', 'lobby', 'direct'].map(from => exclusion(`src/ui/router.ts#registry:ORIGIN_HOME.${from}`, 'Card origin to home screen table read by the Back of stats, quests, leaderboard and online status (#1666); it only selects the home screen a direct-entry Back returns to. It has no markup: each home screen and each card is shown by its own case.')),
  ...['shown', 'covered', 'closed'].map(state => exclusion(`src/ui/contracts/leaderboard.ts#state:LeaderboardScreenState.${state}`, 'Where the open leaderboard screen is, read by the leaderboard service on every background reload (#1438); it only decides whether the reload runs, skips or ends. It has no markup: the screen renders the same view in every state.')),
  ...['profile', 'play', 'direct'].map(from => exclusion(`src/ui/context.ts#state:LeaderboardFrom.${from}`, 'Opener remembered by the leaderboard screen; it only selects where Back returns (closeParent and the direct-entry fallback). The leaderboard markup is identical for every opener.')),
  ...['step1', 'step2', 'tour'].map(from => exclusion(`src/ui/context.ts#state:ProfileFrom.${from}`, 'Opener recorded by showProfile(); it only selects the screen Close returns to and the leave side effects. The profile markup is identical for every opener.')),
  ...['tour', 'onboarding', 'profile', 'tournamentSetup', 'settings', 'onlineLobby', 'matchSetup'].map(owner => exclusion(`src/ui/menu-nav.ts#state:ChipOwner.${owner}`, 'Return value of chipOwner() choosing which owning screen re-renders after a chip click. Chip markup is identical in every owner and is shown by that owner\'s own case.')),
  ...['menu', 'overlay'].map(group => exclusion(`src/ui/router.ts#state:ScreenGroup.${group}`, 'Router grouping that decides which sibling panel is hidden on show(); it has no markup, and every panel is covered by its own screen case.')),
  ...['5', '10', '15', '21', '25'].map(target => exclusion(`src/data/economy.ts#registry:SET_EXTRA_BY_TARGET.${target}`, 'Gold bonus per set target read by profile/economy.ts setExtraFor(); the UI renders only the computed award totals of the game-over screen, never this table.')),
  exclusion('src/data/economy.ts#registry:BOT_FACTOR.*computed', 'Gold multiplier per bot level read by profile/economy.ts; the UI renders only the computed award totals of the game-over screen, never this table.'),
  exclusion('src/ui/components/logo.ts#registry:SPIN.stop', 'Logo spin physics constant (rest threshold); changes motion speed only, no distinct visual state.'),
  ...['rarity', 'season', 'cosmeticSet', 'setCategory', 'inventoryCategory', 'headShape', 'itemPart', 'variant', 'ball', 'diff', 'setupSpeed', 'fxFlag', '*computed', 'visitMode', 'accountStatus', 'accountStatusHint', 'eventAction', 'questGoal', 'questHelp', 'questModifier']
    .map(name => exclusion(`src/ui/text-keys.ts#registry:TEXT_KEY_FAMILIES.${name}`, 'Test-only list of runtime-built text key families read by tests/unit/i18n/dynamic-keys.test.ts; it renders nothing, and each key is shown by the case of the screen that calls its builder.')),
];
