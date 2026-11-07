import type { CaseDecl, Obligation } from './types';

/**
 * Snapshot of the live registries the catalog enumerates (colours, balls, items, item slots, countries,
 * achievements, input devices). Node scripts cannot import src/ (extensionless specifiers), so the
 * snapshot is committed here and tests/unit/ui-library/t3-contract.test.ts compares every list with the
 * live registry: adding or removing a member fails that test until this file and the registry cases follow.
 * ITEMS is built by flatMap/spread, so its full list is only available at runtime; that is why it lives here.
 */
export const COLORS: readonly string[] = ['Orange', 'Blau', 'Grün', 'Pink', 'Gelb', 'Lila', 'Rot', 'Türkis', 'Weiß', 'Hellblau', 'Mint', 'Rosa', 'Koralle', 'Gold', 'Dunkelgrün', 'Oliv', 'Navy', 'Beere', 'Braun', 'Grau', 'Schwarz'];
export const BALLS: readonly string[] = ['ball:white', 'ball:swirl', 'ball:beach', 'ball:panels', 'ball:leather', 'ball:sunset', 'ball:football', 'ball:basketball', 'ball:tennis', 'ball:watermelon', 'ball:rainbow', 'ball:earth', 'ball:smiley', 'ball:donut', 'ball:logo'];
export const HAIR_TINTS: readonly string[] = ['schwarz', 'blond', 'rot', 'grau', 'blau', 'rosa'];
export const ITEMS: readonly string[] = ['bumps', 'plain', 'spiky', 'roundeyes', 'roundeyes:blau', 'roundeyes:grün', 'roundeyes:braun', 'roundeyes:lila', 'cateyes', 'cateyes:blau', 'cateyes:grün', 'cateyes:braun', 'cateyes:lila', 'buttoneyes', 'buttoneyes:blau', 'buttoneyes:grün', 'buttoneyes:braun', 'buttoneyes:lila', 'sleepyeyes', 'sleepyeyes:blau', 'sleepyeyes:grün', 'sleepyeyes:braun', 'sleepyeyes:lila', 'sunglasses', 'sunglasses:gelb', 'sunglasses:weiß', 'sunglasses:rosa', 'cap', 'cap:rot', 'cap:gelb', 'cap:lila', 'headband', 'headband:rot', 'headband:gelb', 'headband:lila', 'napoleon', 'napoleon:rot', 'napoleon:blau', 'napoleon:weiß', 'crown', 'crown:weiß', 'crown:rosa', 'pirate', 'pirate:rot', 'pirate:blau', 'pirate:lila', 'bikehelmet', 'bikehelmet:rot', 'bikehelmet:gelb', 'bikehelmet:lila', 'soldierhelmet', 'soldierhelmet:grau', 'soldierhelmet:braun', 'wizard', 'wizard:blau', 'wizard:rot', 'wizard:gelb', 'shorthair', 'shorthair:schwarz', 'shorthair:blond', 'shorthair:rot', 'shorthair:grau', 'shorthair:blau', 'shorthair:rosa', 'sidepart', 'sidepart:schwarz', 'sidepart:blond', 'sidepart:rot', 'sidepart:grau', 'sidepart:blau', 'sidepart:rosa', 'curls', 'curls:schwarz', 'curls:blond', 'curls:rot', 'curls:grau', 'curls:blau', 'curls:rosa', 'mohawk', 'mohawk:schwarz', 'mohawk:blond', 'mohawk:rot', 'mohawk:grau', 'mohawk:blau', 'mohawk:rosa', 'longhair', 'longhair:schwarz', 'longhair:blond', 'longhair:rot', 'longhair:grau', 'longhair:blau', 'longhair:rosa', 'bun', 'bun:schwarz', 'bun:blond', 'bun:rot', 'bun:grau', 'bun:blau', 'bun:rosa', 'walrus', 'walrus:schwarz', 'walrus:blond', 'walrus:rot', 'walrus:grau', 'walrus:blau', 'walrus:rosa', 'handlebar', 'handlebar:schwarz', 'handlebar:blond', 'handlebar:rot', 'handlebar:grau', 'handlebar:blau', 'handlebar:rosa', 'pencil', 'pencil:schwarz', 'pencil:blond', 'pencil:rot', 'pencil:grau', 'pencil:blau', 'pencil:rosa', 'chevron', 'chevron:schwarz', 'chevron:blond', 'chevron:rot', 'chevron:grau', 'chevron:blau', 'chevron:rosa', 'fumanchu', 'fumanchu:schwarz', 'fumanchu:blond', 'fumanchu:rot', 'fumanchu:grau', 'fumanchu:blau', 'fumanchu:rosa', 'lei', 'lei:rot', 'lei:gelb', 'lei:lila', 'goldchain', 'goldchain:silber', 'goldchain:roségold', 'piratebelt', 'piratebelt:blau', 'piratebelt:lila', 'piratebelt:gelb', 'tutu', 'tutu:weiß', 'tutu:lila', 'overalls', 'overalls:grün', 'overalls:braun', 'vampirecape', 'vampirecape:rot', 'vampirecape:lila', 'leatherbelt', 'leatherbelt:schwarz', 'leatherbelt:braun'];
export const SLOTS: readonly string[] = ['headShape', 'hair', 'head-top', 'eyes', 'eye-line', 'mouth', 'neck', 'body'];
export const COUNTRIES: readonly string[] = ['DE', 'AT', 'CH', 'NL', 'BE', 'FR', 'IT', 'ES', 'PT', 'GB', 'IE', 'DK', 'SE', 'NO', 'FI', 'PL', 'CZ', 'HU', 'GR', 'TR', 'UA', 'US', 'CA', 'MX', 'BR', 'AR', 'JP', 'KR', 'CN', 'IN', 'AU', 'NZ', 'ZA', 'XX'];
export const ACHIEVEMENTS: readonly string[] = ['games', 'wins', 'points', 'touches', 'smashes', 'smashgame', 'rally', 'streak', 'bothard', 'shutouts', 'comebacks', 'turbo', 'bo3', 'clean', 'tours', 'invites', 'sun', 'turtle', 'fish', 'post', 'deadball', 'owl', 'zero', 'credits', 'time', 'screensaver'];
export const DEVICES: readonly string[] = ['mouse', 'wasd', 'arrows', 'gamepad', 'touch', 'tilt'];


const U = 'src/ui/screens/', C = 'src/ui/components/';
const chip = `${C}chips.ts`, tip = `${C}help-tip.ts`;
/** One reviewed occurrence: candidate id (relative to its file) -> family -> required states -> cases that show them. */
const at = (file: string, id: string, family: string, states: readonly string[], cases: readonly string[]): Obligation =>
  ({ key: `${file}#${id}`, family, states, cases });
const tipCase = (member: string, state: string): Obligation => at(tip, `state:TipEvent.${member}`, 'help-tip event', [state], ['help-tip']);
/** Registry members map one-to-one onto the same-named state of their registry case. */
const members = (file: string, ids: readonly string[], names: readonly string[], family: string, kase: string): Obligation[] =>
  names.flatMap(name => ids.map(id => at(file, id.replace('*', name), family, [name], [kase])));

const HOME = ['home-guest', 'home-profile'];
const exclusion = (key: string, reason: string): Obligation => ({ key, states: [], cases: [], exclusion: { reason } });

/**
 * Reviewed source -> family occurrence -> state -> case mapping. Everything not listed here is a visible
 * `unmapped-candidate` gap; T4-T6 extend this list, nothing is bulk-excluded.
 */
export const obligations: readonly Obligation[] = [
  // --- T2 foundations and controls ---
  at(chip, 'control:create:button@chips', 'selection chip', ['normal', 'selected', 'native-disabled'], ['chips-basic']),
  at(chip, 'control:create:button@mkChip', 'button chip', ['normal'], ['chips-basic']),
  at(tip, 'control:create:button@mountHelpTip', 'help-tip', ['closed', 'hover', 'sticky', 'escape'], ['help-tip']),
  tipCase('hover-in', 'hover'), tipCase('hover-out', 'closed'), tipCase('click', 'sticky'),
  tipCase('outside-click', 'outside-click'), tipCase('escape', 'escape'), tipCase('key-enter-space', 'keyboard-activate'),
  at(`${C}tilt-sensitivity.ts`, 'control:create:input@mountTiltSensitivity', 'range field', ['tilt-permission'], ['settings-tilt-permission']),
  at(`${C}app-controls.ts`, 'control:button#settings-button', 'icon button', ['default'], ['settings-default']),

  // --- Home (main-menu.ts) ---
  at(`${U}main-menu.ts`, 'screen:m-step1', 'home screen', ['profile-guest', 'profile-active', 'purist-dock-reduced'], ['home-guest', 'home-profile', 'home-purist']),
  at(`${U}main-menu.ts`, 'control:button#m-profile1', 'profile pill', ['profile-guest', 'profile-active'], HOME),
  at(`${U}main-menu.ts`, 'control:button#m-playbig', 'primary play button', ['profile-guest'], ['home-guest']),
  ...['bot', 'tournament', 'online'].map(m => at(`${U}main-menu.ts`, `control:button[data-quick=${m}]`, 'quick start', ['profile-guest'], ['home-guest'])),
  at(`${U}main-menu.ts`, 'control:button[data-quick=2p]', 'quick start', ['profile-guest', 'quick-2p-locked'], ['home-guest', 'home-two-player-locked']),
  at(`${U}main-menu.ts`, 'control:button#m-credits1', 'text link button', ['profile-guest'], ['home-guest']),
  at(`${U}main-menu.ts`, 'control:button#m-admin1', 'dock icon', ['admin-hidden', 'admin-visible'], ['home-guest', 'home-admin']),
  at(`${U}main-menu.ts`, 'control:button#m-inv1', 'dock icon', ['inventory-locked', 'inventory-unlocked', 'purist-dock-reduced'], ['home-guest', 'home-profile', 'home-purist']),
  at(`${U}main-menu.ts`, 'control:button#m-shop1', 'dock icon', ['shop-hidden'], ['home-guest']),
  at(`${U}main-menu.ts`, 'control:button#m-replays1', 'dock icon', ['profile-active', 'purist-dock-reduced'], ['home-profile', 'home-purist']),
  at(`${U}main-menu.ts`, 'control:button#m-ach1', 'dock icon', ['profile-active', 'purist-dock-reduced'], ['home-profile', 'home-purist']),
  at(`${U}main-menu.ts`, 'control:button#m-account1', 'dock icon', ['account-hidden', 'account-signed-out', 'account-signed-in'], ['home-guest', 'home-account-signed-out', 'home-account-signed-in']),
  at(`${U}main-menu.ts`, 'control:button#m-account-nudge', 'nudge', ['account-nudge-shown', 'account-nudge-dismissed', 'account-nudge-suppressed'], ['home-account-signed-out', 'home-purist']),

  // --- Mode select ---
  at(`${U}mode-select.ts`, 'screen:m-sub', 'mode select screen', ['all-modes'], ['mode-select']),
  at(`${U}mode-select.ts`, 'control:button#m-sub-back', 'back button', ['all-modes'], ['mode-select']),
  ...['bot', 'bots', 'tournament', 'online'].map(m => at(`${U}mode-select.ts`, `control:button[data-mode=${m}]`, 'mode card', [m], ['mode-select'])),
  at(`${U}mode-select.ts`, 'control:button[data-mode=2p]', 'mode card', ['2p', '2p-locked'], ['mode-select', 'mode-select-two-player-locked']),

  // --- Match setup ---
  at(`${U}match-setup.ts`, 'screen:m-step2', 'setup screen', ['bot', 'bots', 'local-two', 'tournament-match', 'custom-rules'], ['setup-bot', 'setup-bots', 'setup-local-two', 'setup-tournament-match', 'setup-custom-rules']),
  at(`${U}match-setup.ts`, 'control:button#m-back', 'back button', ['regular-rules'], ['setup-bot']),
  ...[1, 2].flatMap(i => [
    at(`${U}match-setup.ts`, `control:button#pf-edit${i}`, 'profile slot button', ['profile-slot'], ['setup-bot']),
    at(`${U}match-setup.ts`, `control:button#pf-detach${i}`, 'profile slot button', ['profile-slot'], ['setup-bot']),
    at(`${U}match-setup.ts`, `control:input#n-name${i}`, 'name field', ['guest-slot', 'slots'], ['setup-bot', 'setup-local-two']),
    at(`${U}match-setup.ts`, `control:button#n-rnd${i}`, 'random-name button', ['guest-slot', 'slots'], ['setup-bot', 'setup-local-two']),
  ]),
  at(`${U}match-setup.ts`, 'control:button#m-play', 'primary play button', ['regular-rules', 'input-free', 'play-disabled', 'paused-resume'], ['setup-bot', 'setup-local-two', 'setup-local-two-conflict', 'setup-paused']),
  exclusion(`${U}match-setup.ts#control:button#m-main`, 'Always `hidden` in the markup and no source ever unhides it; only its click handler exists, so it renders nothing.'),
  exclusion(`${U}match-setup.ts#control:button#m-resume`, 'Always `hidden` in the markup and no source ever unhides it; paused resume is the primary #m-play button.'),
  at(`${C}input-selection.ts`, 'control:create:button@deviceSelectionChips', 'device chips', ['default'], ['onboarding']),
  at(`${C}input-selection.ts`, 'control:create:button@inputSelectionChips', 'device chips', ['regular-rules', 'local-two'], ['setup-bot', 'setup-local-two']),
  at(`${C}slot.ts`, 'control:create:input@renderSlot', 'slot name field', ['slots'], ['setup-local-two']),

  // --- Tournament setup ---
  at(`${U}tournament-setup.ts`, 'screen:m-tour', 'tournament setup screen', ['default', 'populated', 'long-names', 'setup-flow'], ['tournament-setup']),
  at(`${U}tournament-setup.ts`, 'control:button#t-back', 'back button', ['default'], ['tournament-setup']),
  at(`${U}tournament-setup.ts`, 'control:button#t-start', 'primary play button', ['default', 'populated'], ['tournament-setup']),
  at(`${U}tournament-setup.ts`, 'control:create:button@renderTourSetup', 'player row button', ['populated'], ['tournament-setup']),

  // --- Onboarding ---
  at(`${U}onboarding.ts`, 'screen:m-onboard', 'onboarding screen', ['default', 'editing-draft', 'tilt-pending', 'tilt-denied'], ['onboarding']),
  at(`${U}onboarding.ts`, 'control:input#ob-name', 'name field', ['default', 'editing-draft'], ['onboarding']),
  at(`${U}onboarding.ts`, 'control:button#ob-rnd', 'random-name button', ['editing-draft'], ['onboarding']),
  at(`${U}onboarding.ts`, 'control:select#ob-country', 'country select', ['default'], ['onboarding']),
  at(`${U}onboarding.ts`, 'control:select#ob-lang', 'language select', ['default'], ['onboarding']),
  at(`${U}onboarding.ts`, 'control:button#ob-go', 'primary button', ['default'], ['onboarding']),

  // --- Profile ---
  at(`${U}profile.ts`, 'screen:m-profile', 'profile screen', ['stats', 'achievements', 'settings', 'no-level-head'], ['profile-stats', 'profile-achievements', 'profile-settings', 'profile-purist']),
  at(`${U}profile.ts`, 'control:button[data-tab=stats]', 'tab chip', ['tabs-visible'], ['profile-stats']),
  at(`${U}profile.ts`, 'control:button#pf-tab-ach', 'tab chip', ['tabs-visible', 'no-achievements-tab'], ['profile-achievements', 'profile-purist']),
  at(`${U}profile.ts`, 'control:input#pf-name', 'name field', ['settings'], ['profile-settings']),
  at(`${U}profile.ts`, 'control:button#pf-rnd', 'random-name button', ['settings'], ['profile-settings']),
  at(`${U}profile.ts`, 'control:select#pf-country', 'country select', ['settings'], ['profile-settings']),
  at(`${U}profile.ts`, 'control:button#pf-stats-open', 'link button', ['settings'], ['profile-settings']),
  at(`${U}profile.ts`, 'control:button#pf-del', 'destructive button', ['idle', 'delete-group'], ['profile-delete-confirm', 'profile-settings']),
  at(`${U}profile.ts`, 'control:button#pf-del-cancel', 'destructive button', ['armed', 'cancelled'], ['profile-delete-confirm']),
  at(`${U}profile.ts`, 'control:button#pf-del-go', 'destructive button', ['armed', 'ready'], ['profile-delete-confirm']),
  at(`${U}profile.ts`, 'control:button#pf-back', 'primary button', ['settings'], ['profile-settings']),

  // --- Settings (T1 cases) ---
  at(`${U}settings.ts`, 'screen:m-settings', 'settings screen', ['default'], ['settings-default']),
  at(`${U}settings.ts`, 'control:button#settings-tilt-calibrate', 'button', ['tilt-permission'], ['settings-tilt-permission']),
  at(`${U}settings.ts`, 'control:button#m-settings-back', 'back button', ['default', 'paused-participants'], ['settings-default', 'settings-paused-participants']),
  at(`${U}settings.ts`, 'control:create:button@renderSettings', 'device chips', ['paused-participants'], ['settings-paused-participants']),

  // --- Credits ---
  at(`${U}credits.ts`, 'screen:m-credits', 'credits screen', ['default'], ['credits']),
  at(`${U}credits.ts`, 'control:button#m-credits-back', 'back button', ['default'], ['credits']),

  // --- Wardrobe and hidden shop ---
  at(`${U}inventory.ts`, 'screen:m-inventory', 'wardrobe screen', ['owned', 'equipped', 'locked-preview'], ['wardrobe-owned', 'wardrobe-preview-purchase']),
  at(`${U}inventory.ts`, 'control:button#inv-back', 'back button', ['back-above-grid'], ['wardrobe-owned']),
  at(`${U}inventory.ts`, 'control:button#inv-buy', 'buy bar button', ['purchase-confirm', 'affordable', 'unaffordable'], ['wardrobe-preview-purchase']),
  at(`${U}inventory.ts`, 'control:button#inv-no', 'buy bar button', ['cancel', 'focus-returns-to-tile'], ['wardrobe-preview-purchase']),
  at(`${U}inventory.ts`, 'control:button.inv-sw', 'variant swatch', ['owned'], ['wardrobe-owned']),
  at(`${U}inventory.ts`, 'control:button.inv-main', 'item tile', ['owned', 'equipped', 'locked-preview'], ['wardrobe-owned', 'wardrobe-preview-purchase']),
  at(`${U}inventory.ts`, 'control:button.inv-main@2', 'item tile (none)', ['equipped'], ['wardrobe-owned']),
  at(`${U}inventory.ts`, 'control:button.inv-cat', 'category chip', [...SLOTS, 'ball'], ['wardrobe-categories']),
  at(`${U}shop.ts`, 'screen:m-shop', 'shop screen', ['shop'], ['shop-hidden']),
  at(`${U}shop.ts`, 'control:button#shop-back', 'back button', ['shop'], ['shop-hidden']),
  at(`${U}shop.ts`, 'control:button', 'shop tile', ['shop'], ['shop-hidden']),

  // --- Registries: one state per member in the registry case ---
  ...members('src/data/colors.ts', ['registry:COLORS.*', 'registry:PALETTES.*', 'state:ColorName.*'], COLORS, 'colour', 'registry-colors'),
  ...members('src/config/balls.ts', ['registry:BALL_IDS.*'], BALLS, 'ball', 'registry-balls'),
  ...members('src/data/countries.ts', ['registry:COUNTRY_FLAGS.*'], COUNTRIES, 'country', 'registry-countries'),
  ...members('src/data/achievements.ts', ['registry:ACH.*'], ACHIEVEMENTS, 'achievement', 'registry-achievements'),
  ...members('src/profile/input-selection.ts', ['registry:INPUT_ORDER.*'], DEVICES, 'input device', 'registry-devices'),
  ...members('src/data/items.ts', ['registry:ITEM_SLOT_ORDER.*', 'state:ItemSlot.*'], SLOTS, 'item category', 'wardrobe-categories'),
  // ITEMS/FREE_ITEMS are literal heads plus flatMap/spread producers: literals map by id, producers by the runtime-enumerated list.
  ...['bumps', 'plain', 'spiky'].map(id => at('src/data/items.ts', `registry:ITEMS.${id}`, 'item', [id], ['registry-items'])),
  at('src/data/items.ts', 'registry:ITEMS.*computed', 'item producer', ['computed-producers'], ['registry-items']),
  at('src/data/items.ts', 'registry:FREE_ITEMS.bumps', 'item', ['bumps'], ['registry-items']),
  at('src/data/items.ts', 'registry:FREE_ITEMS.*computed', 'item producer', ['computed-producers'], ['registry-items']),
  // Hair tint variants shared by hair and moustache items (colors.ts): shown as registry-items tint states.
  ...['fill', 'edge'].map(k => at('src/data/colors.ts', `registry:HAIR_BASE.${k}`, 'hair tint', ['hair-tint:base'], ['registry-items'])),
  ...HAIR_TINTS.map(tint => at('src/data/colors.ts', `registry:HAIR_TINTS.${tint}`, 'hair tint', [`hair-tint:${tint}`], ['registry-items'])),
  exclusion('src/ui/components/logo.ts#registry:SPIN.kick', 'Logo spin physics constant (kick impulse); changes motion speed only, no distinct visual state.'),
  exclusion('src/ui/components/logo.ts#registry:SPIN.max', 'Logo spin physics constant (angular speed cap); changes motion speed only, no distinct visual state.'),
  exclusion('src/ui/components/logo.ts#registry:SPIN.friction', 'Logo spin physics constant (damping); changes motion speed only, no distinct visual state.'),
  exclusion('src/ui/components/logo.ts#registry:SPIN.stop', 'Logo spin physics constant (rest threshold); changes motion speed only, no distinct visual state.'),
];

const kase = (id: string, ...states: string[]): CaseDecl => ({ id, states });
/**
 * Node-readable mirror of the browser manifest's cases (case modules import browser-only code).
 * The catalog compares this mirror with the manifest at load and reports any drift as a gap.
 */
export const caseDecls: readonly CaseDecl[] = [
  // T1/T2
  kase('chips-basic', 'normal', 'selected', 'native-disabled', 'keyboard'), kase('chips-locked', 'locked', 'selected'),
  kase('chips-colors', 'color', 'random', 'native-disabled'),
  kase('help-tip', 'closed', 'hover', 'sticky', 'outside-click', 'keyboard-activate', 'escape'), kase('help-tip-upward', 'upward'),
  kase('settings-default', 'default'), kase('settings-tilt-permission', 'tilt-permission'), kase('settings-paused-participants', 'paused-participants'),
  kase('canvas-hud', 'settled-score', 'completed-and-unplayed-sets', 'accessibility-description'),
  kase('foundation-headings', 'page-title', 'display-head', 'section-label', 'credits-live'),
  kase('foundation-text', 'row-label', 'body-paragraph'), kase('foundation-links', 'external-anchor', 'keyboard-focus'),
  kase('foundation-buttons', 'primary', 'chip', 'native-disabled', 'aria-disabled'), kase('foundation-tabs', 'tab-on', 'tab-off'),
  kase('foundation-icons', 'settings-cog', 'emoji-icon'), kase('foundation-fields', 'text-field', 'range-field', 'disabled-field'),
  kase('foundation-selection', 'selected', 'unselected', 'locked-group'), kase('foundation-layout', 'row', 'actions-bar', 'wrapping-row'),
  kase('foundation-motion', 'animated', 'reduced-motion'), kase('feedback-toast', 'text-toast', 'achievement-toast'),
  kase('feedback-confirm', 'idle', 'armed-countdown', 'confirm-ready'),
  // T3 home
  kase('home-guest', 'profile-guest', 'inventory-locked', 'shop-hidden', 'admin-hidden', 'account-hidden'),
  kase('home-profile', 'profile-active', 'inventory-unlocked'),
  kase('home-purist', 'purist-dock-reduced', 'account-nudge-suppressed'),
  kase('home-two-player-locked', 'quick-2p-locked'), kase('home-admin', 'admin-visible'),
  kase('home-account-signed-out', 'account-signed-out', 'account-nudge-shown', 'account-nudge-dismissed'),
  kase('home-account-signed-in', 'account-signed-in'),
  // T3 mode select and setup
  kase('mode-select', 'all-modes', 'bot', 'bots', '2p', 'tournament', 'online'), kase('mode-select-two-player-locked', '2p-locked'),
  kase('setup-bot', 'bot', 'profile-slot', 'guest-slot', 'regular-rules', 'setup-flow'), kase('setup-bots', 'bots'),
  kase('setup-local-two', 'local-two', 'slots', 'input-free'), kase('setup-local-two-conflict', 'input-conflict', 'play-disabled'),
  kase('setup-tournament-match', 'tournament-match'), kase('setup-custom-rules', 'custom-rules', 'locked-controls'),
  kase('setup-paused', 'paused-resume'),
  kase('tournament-setup', 'default', 'populated', 'long-names', 'setup-flow'),
  kase('onboarding', 'default', 'editing-draft', 'tilt-pending', 'tilt-denied'),
  // T3 profile, credits, wardrobe, shop
  kase('profile-stats', 'stats', 'tabs-visible'), kase('profile-achievements', 'achievements', 'tabs-visible'),
  kase('profile-settings', 'settings', 'tabs-hidden', 'delete-group'), kase('profile-purist', 'no-level-head', 'no-achievements-tab'),
  kase('profile-delete-confirm', 'idle', 'armed', 'ready', 'cancelled'),
  kase('credits', 'default'),
  kase('wardrobe-owned', 'owned', 'equipped', 'back-above-grid'),
  kase('wardrobe-preview-purchase', 'locked-preview', 'affordable', 'unaffordable', 'purchase-confirm', 'cancel', 'focus-returns-to-tile'),
  kase('wardrobe-categories', 'ball', ...SLOTS),
  kase('shop-hidden', 'shop'),
  // T3 registry selectors: one state per live member
  kase('registry-colors', ...COLORS), kase('registry-balls', ...BALLS), kase('registry-items', ...ITEMS, 'computed-producers', 'hair-tint:base', ...HAIR_TINTS.map(t => `hair-tint:${t}`)),
  kase('registry-countries', ...COUNTRIES), kase('registry-achievements', ...ACHIEVEMENTS), kase('registry-devices', ...DEVICES),
];
