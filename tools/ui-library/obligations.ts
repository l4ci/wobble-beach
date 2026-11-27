import { ICON_GLYPH_GROUPS } from '../../src/config/icon-groups.ts';
export { ICON_GLYPH_GROUPS };
import { COSMETICS, recordItemIds, type CosmeticRecord } from '../../src/data/cosmetic-records.ts';
import { MILESTONE_ITEMS } from '../../src/data/level-rewards.ts';
import type { CaseDecl, Obligation } from './types';

/**
 * Lists of the live registries the catalog enumerates (colours, balls, items, item slots, countries, achievements,
 * input devices). Node scripts cannot import most of src/ (extensionless specifiers), so the other lists are committed
 * snapshots, and tests/unit/ui-library/t3-contract.test.ts compares every list with the live registry.
 * Cosmetics and icon groups come from Node-compatible production leaves imported above instead of a snapshot:
 * colours, balls and items in catalogue order from their records (`src/data/cosmetic-records.ts`, #1431).
 */
const recordsOf = <K extends CosmeticRecord['kind']>(...kinds: K[]): Extract<CosmeticRecord, { kind: K }>[] =>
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
const QUEST_ICON_NAMES = ['matches', 'points', 'touches', 'wins', 'sets', 'smashes', 'dates', 'colors', 'levels', 'fallback'] as const;
const STAT_ICON_NAMES = ['net', 'ball', 'shield', 'glass', 'games', 'wins', 'losses', 'rate', 'streak', 'points', 'touches', 'smash', 'fault', 'rally', 'bot', 'bracket', 'clock', 'coin'] as const;
const STAT_NAMES = ['games', 'wins', 'losses', 'streak', 'winRate', 'points', 'touches', 'smashes', 'faults', 'rally', 'botWins', 'tournaments', 'time', 'gold'] as const;
const STAT_GROUP_NAMES = ['match', 'play', 'foe', 'time'] as const;
const MODE_ICON_NAMES = ['bot', 'bots', '2p', 'tournament', 'online', 'weekly', 'custom'] as const;
export const ICON_SHEET_SURFACES = ['sand', 'day', 'night'].flatMap(surface => [16, 24, 32].map(size => `${surface}-${size}`)).concat(['sand', 'day', 'night'].flatMap(surface => [16, 24, 32].map(size => `flags-${surface}-${size}`)));
export const ICON_SHEET_STATES = ['night-panel', 'night-text', 'night-chip', ...ICON_SHEET_SURFACES, ...Object.entries(ICON_GLYPH_GROUPS).flatMap(([group, names]) => names.map(name => `${group}:${name}`))];
const U = 'src/ui/screens/', C = 'src/ui/components/';
const RECORDS = 'src/data/cosmetic-records.ts';
const chip = `${C}chips.ts`, tip = `${C}help-tip.ts`;
/** Mirrors QUEST_HELP_KINDS in quest-contract.ts (Node scripts cannot import it); the case ids are `quests-help-<kind>`. */
const QUEST_HELP_KINDS = ['standard', 'bot', 'custom', 'completed'] as const;
/** The states of `settings-input-bindings` (the binding editor, #838); the case in cases/menu.ts must declare exactly these. */
const BINDING_STATES = ['default', 'arrows', 'pad-connected', 'pad-disconnected', 'pad-nonstandard', 'capture-key', 'capture-pad', 'conflict', 'conflict-multi', 'reserved', 'reset-confirm', 'not-saved', 'keyboard-focus', 'pad-focus'] as const;
const QUEST_HELP_CASES = QUEST_HELP_KINDS.map(kind => `quests-help-${kind}`);
/** One reviewed occurrence: candidate id (relative to its file) -> family -> required states -> cases that show them. */
const at = (file: string, id: string, family: string, states: readonly string[], cases: readonly string[]): Obligation =>
  ({ key: `${file}#${id}`, family, states, cases });
const tipCase = (member: string, state: string): Obligation => at(tip, `state:TipEvent.${member}`, 'help-tip event', [state], ['help-tip']);
/** Registry members map one-to-one onto the same-named state of their registry case. */
const members = (file: string, ids: readonly string[], names: readonly string[], family: string, kase: string): Obligation[] =>
  names.flatMap(name => ids.map(id => at(file, id.replace('*', name), family, [name], [kase])));


const same = (file: string, domain: string, names: readonly string[], family: string, kase: string): Obligation[] => names.map(n => at(file, `state:${domain}.${n}`, family, [n], [kase]));
/** Chrome occurrences: pause, tournament overlay, in-match chrome, dialogs and the canvas backdrops. */
function t5(): Obligation[] {
  const P = `${U}pause.ts`, O = `${U}tournament-overlay.ts`, G = `${U}game-over.ts`, DAYS = ['dawn', 'noon', 'afternoon', 'dusk', 'night', 'deepnight'];
  const SEASONS = ['newYear', 'valentine', 'stPatrick', 'easter', 'midsummer', 'halloween', 'christmas', 'winter'], FACES = ['neutral', 'jump', 'smash', 'lost', 'cheer'];
  const nav = `${C}navigation-leave.ts`, SKY = 'src/config/sky.ts';
  return [
    at(P, 'screen:m-pause', 'pause screen', ['bot', '2p', 'bots', 'online', 'custom-rules', 'bo1', 'bo3', 'bo5', 'other-sets'], ['pause-overview']),
    at(P, 'control:button#p-resume', 'primary button', ['resume'], ['pause-actions']),
    at(P, 'control:button#p-settings', 'button', ['settings'], ['pause-actions']),
    at(P, 'control:button#p-stats', 'button', ['stats'], ['pause-actions']),
    at(P, 'control:button#p-main', 'leave button', ['give-up', 'leave', 'end-game', 'online-leave'], ['pause-actions', 'pause-online']),
    at(O, 'screen:tour', 'tournament overlay', ['title', 'pending', 'next', 'done', 'winner-loser', 'last-result', 'eliminated', 'input-conflict', 'finished', 'podium', 'stats-box', 'losers-bracket', 'grand-final'],
      ['tournament-running', 'tournament-conflict', 'tournament-finished', 'tournament-double']),
    at(O, 'control:button#t-abort', 'back button', ['abort', 'to-menu'], ['tournament-running', 'tournament-finished']),
    at(O, 'control:button#t-abort-cancel', 'button', ['back'], ['tournament-abort-confirm']),
    at(O, 'control:button#t-abort-go', 'danger button', ['countdown'], ['tournament-abort-confirm']),
    at(O, 'control:button#t-go', 'primary button', ['start', 'start-disabled', 'again'], ['tournament-running', 'tournament-conflict', 'tournament-finished']),
    at(`${U}tilt-hud.ts`, 'control:button#tiltperm', 'permission prompt', ['permission-visible', 'hidden', 'granted-hidden'], ['tilt-hud']),
    at(G, 'control:create:button@render', 'game over button', ['bot', '2p', 'tournament'], ['game-over-buttons']),
    at('index.html', 'control:button#menubtn', 'menu button', ['menu', 'in-match', 'close', 'hidden'], ['menu-button']),
    at(nav, 'control:button#navigation-stay', 'primary button', ['open', 'stay'], ['navigation-leave']),
    at(nav, 'control:button#navigation-confirm-leave', 'button', ['open', 'leave'], ['navigation-leave']),
    ...DAYS.flatMap(d => [at(SKY, `state:Daytime.${d}`, 'daytime backdrop', [d], ['canvas-daytimes']), at(SKY, `registry:DAYTIMES.${d}`, 'daytime backdrop', [d], ['canvas-daytimes'])]),
    ...SEASONS.flatMap(id => [at(SKY, `state:SeasonId.${id}`, 'season decoration', [id], ['canvas-seasons']), at(SKY, `registry:SEASON_IDS.${id}`, 'season decoration', [id], ['canvas-seasons'])]),
    ...FACES.map(kind => at('src/storage/replay-codec.ts', `state:ReplayFace.kind.${kind}`, 'face expression', [kind], ['canvas-faces'])),
  ];
}

/** Account, replay and online occurrences. Status-domain members map one-to-one onto the same-named state of their case. */
function account4(): Obligation[] {
  const A = `${U}account.ts`, M = `${U}admin.ts`, R = `${U}replays.ts`, V = `${U}replay-viewer.ts`;
  const L = `${U}online-lobby.ts`, S = `${U}online-status.ts`, P = `${U}online-pause.ts`, Q = `${U}online-quick-bar.ts`, E = `${U}online-end.ts`, XA = 'src/ui/contracts/account.ts', XM = 'src/ui/contracts/admin.ts', OV = 'src/config/online-view.ts';
  const LB = `${U}leaderboard.ts`, XL = 'src/ui/contracts/leaderboard.ts';
  return [
    at(A, 'control:input#account-email', 'email field', ['anonymous', 'disabled', 'busy'], ['account-session', 'account-busy']),
    at(A, 'control:button#account-send', 'submit button', ['anonymous', 'invalid-link-form', 'busy'], ['account-session', 'account-busy']),
    at(A, 'control:button#account-logout', 'button', ['player', 'admin', 'busy'], ['account-session', 'account-busy']),
    at(A, 'control:button.btn', 'status action button', ['pending-confirmation', 'device-bound', 'disabled', 'paused'], ['account-confirmation', 'account-save-status']),
    ...[['confirm', 'pending-confirmation', 'account-confirmation'], ['connect', 'device-bound', 'account-save-status'], ['reactivate', 'disabled', 'account-save-status'], ['refresh', 'paused', 'account-save-status'], ['resolve', 'conflict', 'account-save-status']]
      .map(([action, state, kase]) => at(A, `state:KontoAction.${action}`, 'status action', [state], [kase])),
    ...same(A, 'KontoModel.form', ['hidden', 'send', 'resend'], 'e-mail form mode', 'account-form'),
    ...same(A, 'AccountDeleteModel.stage', ['request', 'sent', 'final', 'deleted', 'error'], 'deletion stage', 'account-deletion'),
    at(M, 'screen:m-admin', 'admin screen', ['idle', 'loading', 'ready', 'error', 'denied'], ['admin-status', 'admin-tracking']),
    at(M, 'control:button#admin-refresh', 'button', ['ready', 'loading', 'denied'], ['admin-status']),
    at(M, 'control:button#admin-accounts-next', 'next account page', ['ready', 'last-page', 'loading', 'denied'], ['admin-accounts']),
  // The close X is one shared template; each card screen's case shows it (#1112). The wardrobe keeps its own back button.
  at(`${C}close-button.ts`, 'ui-module', 'close X module', ['default'], ['credits']),
  at(`${C}board.ts`, 'ui-module', 'board on the game overlay host', ['narrow', 'default', 'wide', 'title-text'], ['board-hosts']),
  ...same(`${C}board.ts`, 'BoardOptions.size', ['narrow', 'wide'], 'board size', 'board-hosts'),
  at(`${C}scroll-fade.ts`, 'ui-module', 'scroll fade', ['fade-top', 'fade-mid', 'fade-end'], ['panel-fade']),
  at(`${C}text-fit.ts`, 'ui-module', 'label text fit', ['label-fit'], ['home-locale-review']),
  at(`${C}close-button.ts`, 'control:button~ ', 'close X', ['default', 'paused-participants', 'tilt-permission', 'from-menu', 'from-pause', 'close-x', 'close-to-pause', 'close'], ['credits', 'settings-default', 'settings-paused-participants', 'settings-tilt-permission', 'stats-origin', 'setup-bot', 'setup-paused', 'pause-actions']),
    at(R, 'screen:m-replays', 'replays screen', ['empty', 'one', 'long', 'playable'], ['replays-empty', 'replays-one', 'replays-long', 'replays-list']),
    at(R, 'control:button.btn', 'replay open button', ['playable', 'ok', 'checksum', 'invalid'], ['replays-list', 'replays-verdict']),
    at(R, 'control:button.btn@2', 'replay share button', ['ok', 'checksum', 'invalid', 'clipboard-denied', 'too-large', 'try-later'], ['replays-verdict', 'replays-share-denied', 'replays-share-too-large', 'replays-share-try-later']),
    at(R, 'control:button.btn@3', 'replay delete button', ['delete-armed', 'delete-cancelled'], ['replays-list']),
    at(R, 'control:button.btn@4', 'replay delete cancel button', ['delete-armed', 'delete-cancelled'], ['replays-list']),
    at(R, 'control:button.btn@5', 'replay delete confirm button', ['delete-armed', 'delete-ready'], ['replays-list']),
    at(V, 'screen:m-replay-viewer', 'replay viewer', ['paused', 'playing'], ['replay-viewer']),
    at(V, 'control:button#replay-backward', 'transport button', ['paused', 'loading', 'seeked'], ['replay-viewer']),
    at(V, 'control:button#replay-toggle', 'transport button', ['paused', 'playing', 'loading'], ['replay-viewer']),
    at(V, 'control:button#replay-forward', 'transport button', ['paused', 'loading', 'seeked'], ['replay-viewer']),
    at(V, 'control:button#replay-close', 'back button', ['paused'], ['replay-viewer']),
    at(L, 'screen:m-online', 'online lobby', ['default', 'custom-rules'], ['online-lobby']),
    at(L, 'control:button#ol-back', 'back button', ['default'], ['online-lobby']),
    at(L, 'control:button.chip', 'rules chip', ['default', 'custom-rules'], ['online-lobby']),
    at(L, 'control:button.chip@2', 'rules chip', ['default', 'custom-rules'], ['online-lobby']),
    at(L, 'control:button#ol-create', 'primary button', ['default', 'custom-rules'], ['online-lobby']),
    at(L, 'control:input#ol-code', 'code field', ['join-disabled', 'join-ready'], ['online-lobby']),
    at(L, 'control:button#ol-join', 'primary button', ['join-disabled', 'join-ready'], ['online-lobby']),
    at(S, 'screen:m-online-status', 'online status', ['idle', 'waiting', 'connecting', 'found', 'failed'], ['online-status-phases']),
    at(S, 'control:button#os-back', 'back button', ['waiting'], ['online-status-phases']),
    at(S, 'control:button#os-start', 'primary button', ['found-host', 'found-guest'], ['online-status-views']),
    at(S, 'control:button#os-share', 'primary button', ['quick-alternatives', 'host-waiting'], ['online-status-views']),
    at(S, 'control:button#os-standard', 'Standard quick match', ['event-search', 'event-no-opponent', 'event-found'], ['online-event-status']),
    at(S, 'control:button#os-bot', 'primary button', ['quick-alternatives'], ['online-status-views']),
    at(S, 'control:button#os-reload', 'primary button', ['version'], ['online-status-failures']),
    at(S, 'control:button#os-quick-instead', 'Quick instead', ['ranked-waiting-30'], ['online-status-ranked']),
    at(S, 'control:button#os-signin', 'primary button', ['signin'], ['online-status-failures']),
    at(S, 'control:button#os-retry', 'primary button', ['unreachable'], ['online-status-failures']),
    at(P, 'control:button#op-end', 'overlay button', ['can-end'], ['online-pause-remote']),
    at(Q, 'control:button#oq-play', 'overlay button', ['found'], ['online-quick-bar']),
    at(Q, 'control:button#oq-cancel', 'overlay button', ['searching', 'found'], ['online-quick-bar']),
    at(E, 'control:button#oe-rematch', 'overlay button', ['rematch-available', 'rematch-requested', 'connection-lost', 'ranked-no-rematch'], ['online-end']),
    at(E, 'control:button#oe-rematch', 'overlay button', ['ranked-again'], ['online-end-ranked']),
    at(E, 'control:button#oe-newroom', 'overlay button', ['connection-lost'], ['online-end']),
    at(E, 'control:button#oe-leave', 'overlay button', ['rematch-available'], ['online-end']),
    ...same(S, 'StatusModel.kind', ['idle', 'waiting', 'connecting', 'found', 'failed'], 'status kind', 'online-status-phases'),
    ...same(OV, 'OnlineConnPhase', ['idle', 'waiting', 'connecting', 'found', 'failed'], 'connection phase', 'online-status-phases'),
    ...same(OV, 'OnlineFailure', ['not-found', 'full', 'no-direct', 'version', 'closed', 'room-expired', 'queue-full', 'nobody', 'other', 'event-expired', 'event-unavailable', 'ranked', 'signin', 'unreachable'], 'connection failure', 'online-status-failures'),
    ...same(OV, 'OnlineView.phase', ['idle', 'playing', 'paused-local', 'paused-remote', 'reconnecting', 'ended'], 'match phase', 'online-match-phases'),
    ...same(OV, 'OnlineView.pauseRemote', ['menu', 'focus'], 'remote pause reason', 'online-pause-remote'),
    ...same(XA, 'AccountView.status', ['idle', 'signed-out', 'sent', 'error', 'invalid-link', 'wrong-browser', 'wrong-code', 'code-locked', 'code-expired', 'unavailable', 'rate-limited', 'cloud-deleted'], 'account status', 'account-status'),
    ...same(XA, 'AccountView.status', ['save-choice-pending'], 'logout refusal', 'account-sign-out-refused'),
    ...same(XA, 'AccountView.deletionStatus', ['idle', 'sent', 'error', 'unavailable', 'rate-limited', 'deleted'], 'deletion status', 'account-deletion-status'),
    at(XA, 'state:AccountSaveCandidate.source.local', 'save source', ['selection'], ['save-conflict']),
    at(XA, 'state:AccountSaveCandidate.source.account', 'save source', ['selection'], ['save-conflict']),
    at(XA, 'state:AccountSaveCandidate.source.tab', 'save source', ['tab'], ['save-conflict']),
    at(XA, 'state:AccountSaveReply.economy.live', 'economy of a save reply (#1347)', ['selection'], ['save-conflict-economy-live']),
    at(XA, 'state:AccountSaveReply.economy.shadow', 'economy of a save reply (#1347)', ['selection'], ['save-conflict']),
    at(`${C}save-conflict.ts`, 'control:button.btn', 'keep button', ['selection', 'tab'], ['save-conflict']),
    at(`${C}save-conflict.ts`, 'control:button[data-act=later]', 'later button', ['selection'], ['save-conflict']),
    at(`${C}save-conflict.ts`, 'control:button[data-act=back]', 'back button', ['confirm'], ['save-conflict']),
    at(`${C}save-conflict.ts`, 'control:button[data-act=confirm]', 'confirm button', ['confirm'], ['save-conflict']),
    ...same(XA, 'AccountSaveView.status', ['disabled', 'signed-out', 'conflict', 'ready', 'pending', 'paused', 'device-bound', 'rate-limited', 'error', 'local-error'], 'cloud save status', 'account-save-status'),
    ...same(XM, 'AdminView.accountsStatus', ['idle', 'loading', 'ready', 'error', 'denied'], 'account list status', 'admin-accounts'),
    ...same(XM, 'AdminView.status', ['idle', 'loading', 'ready', 'error', 'denied'], 'admin status', 'admin-status'),
    // Leaderboard (#1334): every LeaderboardView status has a same-named state of the leaderboard case.
    at(LB, 'screen:m-leaderboard', 'leaderboard screen', ['off', 'signin', 'loading', 'error', 'empty', 'ready', 'outside', 'no-entry', 'unrated', 'tie', 'long-name', 'hidden'], ['leaderboard', 'leaderboard-hidden']),
    at(LB, 'control:button#lb-retry', 'retry button', ['error'], ['leaderboard']),
    at(`${U}profile.ts`, 'control:button#pf-rank', 'header rank button', ['default', 'focus'], ['profile-rank']),
    ...same(XL, 'LeaderboardView.status', ['off', 'signin', 'loading', 'ready', 'error'], 'leaderboard status', 'leaderboard'),
    ...same('src/storage/replay-codec.ts', 'ReplayVerdict', ['ok', 'checksum', 'invalid'], 'replay verdict', 'replays-verdict'),
  ];
}

const HOME = ['home-guest', 'home-profile'];
const exclusion = (key: string, reason: string): Obligation => ({ key, states: [], cases: [], exclusion: { reason } });

/**
 * Reviewed source -> family occurrence -> state -> case mapping. Everything not listed here is a visible
 * `unmapped-candidate` gap; new sources extend this list, nothing is bulk-excluded.
 */
export const obligations: readonly Obligation[] = [
  at(`${C}icon.ts`, 'ui-module', 'shared accessible DOM icon adapter', ICON_SHEET_STATES, ['icon-set']),
  ...ACHIEVEMENTS.map(id => at('src/render/icons/achievement-registry.ts', `registry:GLYPH_OF.${id}`, 'achievement drawing identity', [id], ['registry-achievements'])),
  ...QUEST_ICON_NAMES.map(name => at('src/render/icons/quest-registry.ts', `state:QuestIconName.${name}`, 'quest drawing identity', [name], ['quests-icons'])),
  at('src/render/icons/registry.ts', 'state:IconDefinition.paint.quest', 'standalone quest paint', [...QUEST_ICON_NAMES], ['quests-icons']),
  at('src/render/icons/registry.ts', 'state:IconDefinition.paint.quest-check', 'credited quest mark paint', ['credited'], ['quests-daily-credited-desktop']),
  at('src/render/icons/registry.ts', 'state:IconDefinition.paint.quest-saving', 'saving quest mark paint', ['clock', 'hourglass', 'dots'], ['quests-saving-marks']),
  at('src/render/icons/registry.ts', 'state:IconDefinition.paint.flag', 'isolated flag SVG paint', COUNTRIES.map(code => `flag:${code}`), ['icon-set']),
  ...Object.entries(ICON_GLYPH_GROUPS).flatMap(([group, names]) => names.map(name => at(`src/render/icons/${group}-registry.ts`, `registry:drawings.${name}`, 'approved icon drawing', [`${group}:${name}`], ['icon-set']))),
  ...Object.entries(ICON_GLYPH_GROUPS).map(([group, names]) => at(`${C}${group}-glyphs.ts`, 'ui-module', 'approved icon contact sheet', names.map(name => `${group}:${name}`), ['icon-set'])),
  at(`${C}glyph-drawing.ts`, 'ui-module', 'comic glyph SVG wrapper', ICON_SHEET_SURFACES.filter(state => !state.startsWith('flags-')), ['icon-set']),
  at(`${U}main-menu.ts`, 'control:button#m-quests', 'quest menu entry', ['entry', 'badge', 'claims', 'all-done', 'pending', 'no-profile', 'unknown', 'purist', 'long-name', 'nudge'], ['quests-home', 'quests-home-badge', 'quests-home-claims', 'quests-home-all-done', 'quests-home-pending', 'quests-home-no-profile', 'quests-home-unknown', 'quests-home-purist', 'quests-home-long-name', 'quests-home-nudge']),
  at(`${U}pause.ts`, 'control:button#p-quests', 'quest pause entry', ['entry', 'open', 'closed'], ['quests-pause']),

  at(`${C}quests.ts`, 'ui-module', 'quest list and inline panel', ['open', 'in-progress', 'claimable', 'complete-pending', 'credited', 'claim-offline', 'period-tabs', 'corner-close', 'clock', 'hourglass', 'dots'], ['quests-saving-marks', 'quests-claim-offline', 'quests-daily-open-desktop', 'quests-daily-in-progress-desktop', 'quests-daily-claimable-desktop', 'quests-daily-complete-pending-desktop', 'quests-daily-credited-desktop', 'quests-pause']),
  at(`${C}quest-icons.ts`, 'ui-module', 'quest icons by goal unit', [...QUEST_ICON_NAMES], ['quests-icons']),
  ...members('src/render/icons/quest-registry.ts', ['registry:QUEST_ICONS.*'], QUEST_ICON_NAMES, 'quest icon drawing', 'quests-icons'),
  ...members(`${C}quest-icons.ts`, ['state:QuestSavingMark.*'], ['clock', 'hourglass', 'dots'], 'quest saving mark', 'quests-saving-marks'),
  // #1408: the quest claim button (the achievement claim look) and the two quest events: ready to claim, claim paid.
  at(`${C}quests.ts`, 'control:button.ach-claim', 'quest claim button', ['claimable', 'claim-offline'], ['quests-daily-claimable-desktop', 'quests-daily-claimable-mobile', 'quests-claim-offline']),
  at('src/ui/contracts/quests.ts', 'state:QuestEvent.kind.ready', 'quest gold ready to claim', ['claimable'], ['quests-daily-claimable-desktop']),
  at('src/ui/contracts/quests.ts', 'state:QuestEvent.kind.credit', 'quest claim paid', ['credited'], ['quests-daily-credited-desktop']),
  at(`${C}quests.ts`, 'control:button[data-quest-retry=save]', 'quest save retry', ['error-retry'], ['quests-error-retry']),
  at(`${U}quests.ts`, 'ui-module', 'quest screen card', ['open', 'period-tabs', 'corner-close'], ['quests-daily-open-mobile', 'quests-pause']),
  at(`${U}quests.ts`, 'screen:m-quests-screen', 'quest screen card', ['open'], ['quests-daily-open-mobile', 'quests-pause']),
  at(`${U}quests.ts`, 'state:QuestsFrom.menu', 'quest menu origin', ['open'], ['quests-daily-open-mobile']),
  at(`${U}quests.ts`, 'state:QuestsFrom.pause', 'quest pause origin', ['open', 'closed'], ['quests-pause']),
  at(`${U}quests.ts`, 'control:select#quest-profile', 'quest participant selection', ['participants'], ['quests-participants']),
  at(`${C}toast.ts`, 'control:create:button@mountQueue', 'dismiss a notification', ['text-toast', 'achievement-toast', 'reward-toast', 'claimed-toast', 'needs-connection-toast', 'stale-quote-toast', 'out-of-season-toast', 'not-booked-toast', 'three-stacked', 'queue-draining', 'dismissed'], ['feedback-toast']),
  ...['ui-module', 'control:button#weekly-event-toggle', 'control:button#weekly-event-close', 'control:button#weekly-event-bot', 'control:button#weekly-event-quick', 'control:button#weekly-event-host', 'control:button#weekly-event-retry'].map(id => at(`${C}weekly-event-entry.ts`, id, 'weekly event admission', ['supported', 'unsupported', 'probing', 'error', 'compound', 'boundary', 'no-profile', 'purist', 'mismatch'], ['weekly-event-supported', 'weekly-event-unsupported', 'weekly-event-probing', 'weekly-event-error', 'weekly-event-compound', 'weekly-event-boundary', 'weekly-event-no-profile', 'weekly-event-purist', 'weekly-event-mismatch'])),

  at(`${U}online-status.ts`, 'ui-module', 'online status module', ['idle', 'event-search', 'event-no-opponent', 'event-found'], ['online-status-phases', 'online-event-status']),
  at(`${U}online-quick-bar.ts`, 'ui-module', 'background search module', ['searching', 'event-background', 'event-accept'], ['online-quick-bar', 'online-event-bar']),
  at(`${U}online-end.ts`, 'ui-module', 'online end module', ['rematch-available', 'event-rematch', 'event-new-week'], ['online-end', 'online-event-end', 'online-event-end-expired']),
  // Module obligations catch text-only producers too; detailed occurrences below still govern variants.
  ...([
    ['account', 'account-session', 'anonymous'], ['admin', 'admin-status', 'ready'], ['leaderboard', 'leaderboard', 'ready'],
    ['control-hint', 'control-hint', 'keyboard'], ['credits', 'credits', 'default'],
    ['game-over', 'game-over-awards', 'one-award'], ['inventory', 'wardrobe-owned', 'owned'],
    ['inventory-model', 'wardrobe-owned', 'owned'],
    ['main-menu', 'home-guest', 'profile-guest'], ['match-setup', 'setup-bot', 'bot'],
    ['match-setup-model', 'setup-bot', 'bot'], ['mode-select', 'mode-select', 'all-modes'],
    ['news', 'news', 'default'], ['not-found', 'not-found', 'default'],
    ['onboarding', 'onboarding', 'default'],
    ['online-lobby', 'online-lobby', 'default'], ['online-pause', 'online-pause-remote', 'menu'],
    ['pause', 'pause-overview', 'bot'], ['profile', 'profile-settings', 'settings'],
    ['replay-viewer', 'replay-viewer', 'paused'], ['replays', 'replays-empty', 'empty'],
    ['settings', 'settings-default', 'default'], ['shop', 'shop-featured-in-season', 'featured-tab'],
    ['stats', 'stats-stats', 'stats'], ['tilt-hud', 'tilt-hud', 'permission-visible'],
    ['touch-sticks', 'touch-sticks', 'sticks'], ['tournament-overlay', 'tournament-running', 'title'],
    ['tournament-setup', 'tournament-setup', 'default'], ['types', 'credits', 'default'],
  ] as const).map(([file, kase, state]) => at(`${U}${file}.ts`, 'ui-module', 'screen module', [state], [kase])),
  ...([
    ['app-controls', 'settings-default', 'default'], ['award-presenter', 'game-over-awards', 'one-award'],
    ['chips', 'chips-basic', 'normal'], ['color-options', 'chips-colors', 'color'],
    ['collection-summary', 'save-conflict', 'selection'], ['save-conflict', 'save-conflict', 'selection'],
    ['confirm', 'feedback-confirm', 'idle'], ['custom-rule-rows', 'pause-overview', 'custom-rules'],
    ['device-icons', 'registry-devices', 'mouse'], ['rule-icons', 'pause-overview', 'custom-rules'],
    ['device-options', 'settings-default', 'default'], ['dropdown', 'dropdown', 'closed'], ['help-tip', 'help-tip', 'closed'],
    ['icon-tooltip', 'icon-tooltip', 'hover'], ['gold-chip', 'wardrobe-sheet', 'sheet-gold'],
    ['input-selection', 'setup-local-two', 'input-free'], ['level-ring', 'level-ring', 'partial'], ['rating-change', 'rating-change', 'gain'],
    ['lock-reason', 'mode-select-two-player-locked', '2p-locked'], ['login-code', 'account-code', 'code-field'],
    ['logo', 'menu-brand', 'home'], ['mode-icons', 'foundation-mode-icons', 'bot'], ['match-status', 'canvas-hud', 'accessibility-description'],
    ['menu-brand', 'menu-brand', 'home'], ['navigation-leave', 'navigation-leave', 'open'],
    ['reaction-hint', 'settings-default', 'default'], ['slot', 'setup-local-two', 'slots'],
    ['range-number', 'foundation-range-number', 'volume'],
    ['spinner', 'feedback-spinner', 'boot-screen'], ['start-wait', 'feedback-start-wait', 'waiting'], ['tab-row', 'tab-row', 'first-active'], ['chip-row', 'chip-row', 'first-active'],
    ['tilt-sensitivity', 'settings-tilt-permission', 'tilt-permission'], ['toast', 'feedback-toast', 'text-toast'],
    ['toggle-switch', 'toggle-switch', 'off'], ['fullscreen-offer', 'fullscreen-offer', 'shown'],
  ] as const).map(([file, kase, state]) => at(`${C}${file}.ts`, 'ui-module', 'component module', [state], [kase])),
  exclusion(`${C}sole-profile-save.ts#ui-module`, 'Account-save selection coordinator with no markup, styles or rendered output; its callers own the account/onboarding views.'),
  at(`${C}participant-mark.ts`, 'ui-module', 'component module', ['found-host', 'bot'], ['online-status-views', 'setup-bot']),
  at(`${C}reaction-wheel.ts`, 'ui-module', 'component module', ['open'], ['reaction-picker-touch']),
  // --- stats groups and icons (#1129) ---
  at(`${C}stat-groups.ts`, 'ui-module', 'component module', ['groups'], ['stats-icons']),
  at(`${C}stat-icons.ts`, 'ui-module', 'component module', ['icon-net'], ['stats-icons']),
  ...STAT_ICON_NAMES.map(n => at('src/render/icons/stat-registry.ts', `state:StatIconId.${n}`, 'stat icon', [`icon-${n}`], ['stats-icons'])),
  ...STAT_ICON_NAMES.map(n => at('src/render/icons/stat-registry.ts', `registry:STAT_ICON_PATHS.${n}`, 'stat icon path', [`icon-${n}`], ['stats-icons'])),
  ...STAT_NAMES.map(n => at(`${C}stat-icons.ts`, `registry:STAT_IDS.${n}`, 'stat id', [`stat-${n}`], ['stats-icons'])),
  ...STAT_NAMES.map(n => at(`${C}stat-icons.ts`, `registry:STAT_ICON.${n}`, 'stat icon', [`stat-${n}`], ['stats-icons'])),
  ...STAT_GROUP_NAMES.flatMap(n => [at(`${C}stat-icons.ts`, `state:StatGroupId.${n}`, 'stat group', [`group-${n}`], ['stats-icons']), at(`${C}stat-icons.ts`, `registry:STAT_GROUP_ICON.${n}`, 'stat group icon', [`group-${n}`], ['stats-icons'])]),
  // --- foundations and controls ---
  ...same(`${C}mode-icons.ts`, 'ModeIconId', MODE_ICON_NAMES, 'mode icon', 'foundation-mode-icons'),
  ...members(`${C}mode-icons.ts`, ['registry:MODE_ICON_PATHS.*'], MODE_ICON_NAMES, 'mode icon path', 'foundation-mode-icons'),
  at(chip, 'control:create:button@chips', 'selection chip', ['normal', 'selected', 'native-disabled'], ['chips-basic']),
  at(chip, 'control:create:button@mkChip', 'button chip', ['normal', 'difficulty-0', 'difficulty-1', 'difficulty-2'], ['chips-basic', 'weekly-event-supported']),
  at(`${C}toggle-switch.ts`, 'control:create:button@toggleSwitch', 'toggle switch', ['off', 'on', 'focus-off', 'focus-on', 'pressed', 'disabled-off', 'disabled-on', 'locale-en'], ['toggle-switch']),
  at(`${C}dropdown.ts`, 'control:create:button@dropdown', 'dropdown', ['closed', 'open', 'selected', 'disabled', 'long-list', 'long-label', 'with-icons', 'with-icons-open'], ['dropdown']),
  // Menu and pad actions act on the open list: the open state shows the list they drive.
  ...(['up', 'down', 'left', 'right', 'confirm', 'back', 'pause'] as const).map(action => at(`${C}dropdown.ts`, `state:DropdownAction.${action}`, 'open-list menu action', ['open'], ['dropdown'])),
  at(`${C}binding-editor.ts`, 'ui-module', 'component module', [...BINDING_STATES], ['settings-input-bindings']),
  at(`${C}binding-editor.ts`, 'control:create:button@button', 'binding row and panel button (row, Cancel, Swap, Reset, Retry)', [...BINDING_STATES], ['settings-input-bindings']),
  at(`${C}tab-row.ts`, 'control:create:button@tabRow', 'tab', ['first-active', 'second-active', 'focus-inactive', 'focus-active', 'locale-en', 'three-tabs'], ['tab-row']),
  at(tip, 'control:create:button@mountHelpTip', 'help-tip', ['closed', 'hover', 'sticky', 'escape'], ['help-tip']),
  at(tip, 'control:create:button@mountRichHelpTip', 'quest help button', ['closed', 'open'], [...QUEST_HELP_CASES]),
  at(`${C}quest-help.ts`, 'ui-module', 'quest help panel content', ['closed', 'open'], [...QUEST_HELP_CASES]),
  tipCase('hover-in', 'hover'), tipCase('hover-out', 'closed'), tipCase('click', 'sticky'),
  tipCase('outside-click', 'outside-click'), tipCase('escape', 'escape'), tipCase('key-enter-space', 'keyboard-activate'),
  at(`${C}range-number.ts`, 'control:create:input@mountRangeNumber', 'range and number fields', ['volume', 'tilt', 'locale-en'], ['foundation-range-number']),
  at(`${C}app-controls.ts`, 'control:button#settings-button', 'icon button', ['default'], ['settings-default']),

  // --- Home (main-menu.ts) ---
  at(`${U}main-menu.ts`, 'screen:m-step1', 'home screen', ['profile-guest', 'profile-active', 'purist-dock-reduced', 'history-empty', 'history-full', 'history-locked', 'locale-review', 'duo-browser-landscape'], ['home-guest', 'home-profile', 'home-purist', 'home-history-empty', 'home-history-full', 'home-history-locked', 'home-locale-review']),
  at(`${U}main-menu.ts`, 'control:button#m-profile1', 'profile pill', ['profile-guest', 'profile-active', 'account-hidden', 'account-signed-out', 'account-signed-in'], [...HOME, 'home-account-signed-out', 'home-account-signed-in']),
  at(`${U}main-menu.ts`, 'control:button#m-playbig', 'primary play button', ['profile-guest'], ['home-guest']),
  ...['bot', 'online'].map(m => at(`${U}main-menu.ts`, `control:button[data-quick=${m}]`, 'quick start', ['profile-guest'], ['home-guest'])),
  at(`${U}main-menu.ts`, 'control:button#m-event', 'event chip', ['event-chip'], ['home-event']),
  at(`${U}main-menu.ts`, 'control:button#m-gold', 'gold balance, opens the shop', ['gold-chip'], ['home-profile']),
  at(`${U}main-menu.ts`, 'screen:m-step1', 'gold chip note: gold waiting to be booked (#1346)', ['gold-pending'], ['home-gold-pending']),
  at(`${U}main-menu.ts`, 'control:button#m-inv1', 'dock icon', ['inventory-locked', 'inventory-unlocked', 'purist-dock-reduced'], ['home-guest', 'home-profile', 'home-purist']),
  at(`${U}main-menu.ts`, 'control:button#m-purist', 'label button', ['purist-label'], ['home-purist']),
  at(`${U}main-menu.ts`, 'control:button#m-shop1', 'dock icon', ['shop-hidden', 'shop-visible', 'purist-dock-reduced'], ['home-guest', 'home-profile', 'home-purist']),
  at(`${U}main-menu.ts`, 'control:button#m-replays1', 'dock icon', ['profile-active', 'purist-dock-reduced'], ['home-profile', 'home-purist']),
  at(`${U}main-menu.ts`, 'control:button#m-ach1', 'dock icon', ['profile-active', 'purist-dock-reduced'], ['home-profile', 'home-purist']),
  // One tagline is drawn at random per visit; each is a text variant of the brand's home state.
  ...['lan', 'free', 'again', 'gg', 'set', 'ball', 'wind', 'lag', 'controller', 'skill', 'sport', 'grass', 'sunscreen', 'sand', 'boss', 'abs']
    .map(k => at(`${U}main-menu.ts`, `registry:MAIN_TAGLINES.menu.main.tagline.${k}`, 'home tagline', ['home'], ['menu-brand'])),
  at(`${U}main-menu.ts`, 'control:button#m-account-nudge', 'nudge', ['account-nudge-shown', 'account-nudge-dismissed', 'account-nudge-suppressed'], ['home-account-signed-out', 'home-purist']),

  // --- Mode select ---
  at(`${U}mode-select.ts`, 'screen:m-sub', 'mode select screen', ['all-modes'], ['mode-select']),
  at(`${U}mode-select.ts`, 'control:button#m-sub-back', 'back button', ['all-modes'], ['mode-select']),
  at(`${U}mode-select.ts`, 'control:button.modebtn', 'mode tile', ['bot', 'bots', '2p', '2p-locked', 'tournament'], ['mode-select', 'mode-select-two-player-locked']),
  // Online card (#1426): Quick-Match and Freund einladen under the tiles.
  ...['ui-module', 'control:button#oc-quick', 'control:button#oc-friend'].map(id => at(`${C}online-card.ts`, id, 'online card', ['default', 'signed-out', 'accounts-off'], ['online-card', 'online-card-signed-out', 'online-card-accounts-off'])),
  // Ranked and the leaderboard link (#1426 T2): signed in, signed out (Ranked opens sign-in); not rendered with accounts off.
  ...['control:button#oc-ranked', 'control:button#oc-leaderboard'].map(id => at(`${C}online-card.ts`, id, 'online card', ['default', 'signed-out'], ['online-card', 'online-card-signed-out'])),
  at(`${C}online-card.ts`, 'state:OnlineCardModel.state.default', 'online card state', ['default'], ['online-card']),
  at(`${C}online-card.ts`, 'state:OnlineCardModel.state.signed-out', 'online card state', ['signed-out'], ['online-card-signed-out']),
  at(`${C}online-card.ts`, 'state:OnlineCardModel.state.accounts-off', 'online card state', ['accounts-off'], ['online-card-accounts-off']),
  // Server reach and a running search (#1426 T3): the three buttons are disabled; offline and unreachable show the status line and Retry.
  ...['ui-module', 'control:button#oc-quick', 'control:button#oc-friend', 'control:button#oc-ranked', 'control:button#oc-leaderboard'].map(id => at(`${C}online-card.ts`, id, 'online card', ['unreachable', 'offline', 'search-running'], ['online-card-unreachable', 'online-card-offline', 'online-card-search-running'])),
  at(`${C}online-card.ts`, 'control:button#oc-retry', 'online card retry', ['unreachable', 'offline', 'retried'], ['online-card-unreachable', 'online-card-offline']),
  ...(['offline', 'unreachable', 'search-running'] as const).map(state => at(`${C}online-card.ts`, `state:OnlineCardModel.state.${state}`, 'online card state', [state], [`online-card-${state}`])),
  at('src/config/online-view.ts', 'state:OnlineReach.ok', 'online card reach', ['default'], ['online-card']),
  // The one rule for whether a ranked search can start (#1425): the Online card and Nochmal Ranked on the online end screen.
  at(`${C}online-card.ts`, 'control:button#oc-ranked', 'online card', ['lookup-pending'], ['online-card-lookup']),
  at(`${C}online-card.ts`, 'state:RankedStart.hidden', 'ranked start rule', ['accounts-off'], ['online-card-accounts-off']),
  at(`${C}online-card.ts`, 'state:RankedStart.wait', 'ranked start rule', ['lookup-pending'], ['online-card-lookup']),
  at(`${C}online-card.ts`, 'state:RankedStart.sign-in', 'ranked start rule', ['signed-out'], ['online-card-signed-out']),
  at(`${C}online-card.ts`, 'state:RankedStart.blocked', 'ranked start rule', ['unreachable', 'offline'], ['online-card-unreachable', 'online-card-offline']),
  at(`${C}online-card.ts`, 'state:RankedStart.search', 'ranked start rule', ['default', 'ranked-again'], ['online-card', 'online-end-ranked']),
  ...(['offline', 'unreachable'] as const).map(reach => at('src/config/online-view.ts', `state:OnlineReach.${reach}`, 'online card reach', [reach], [`online-card-${reach}`])),

  // --- Match setup ---
  at(`${U}match-setup.ts`, 'screen:m-step2', 'setup screen', ['bot', 'bots', 'local-two', 'tournament-match', 'custom-rules', 'vs-name-line', 'vs-detail-line', 'vs-two-names'], ['setup-bot', 'setup-bots', 'setup-local-two', 'setup-tournament-match', 'setup-custom-rules', 'setup-vs-bot-names', 'setup-vs-two-names']),
  ...[1, 2].flatMap(i => [
    at(`${U}match-setup.ts`, `control:button#pf-edit${i}`, 'profile slot button', ['profile-slot'], ['setup-bot']),
    at(`${U}match-setup.ts`, `control:button#pf-detach${i}`, 'profile slot button', ['profile-slot'], ['setup-bot']),
    at(`${U}match-setup.ts`, `control:input#n-name${i}`, 'name field', ['guest-slot', 'slots'], ['setup-bot', 'setup-local-two']),
    at(`${U}match-setup.ts`, `control:button#n-rnd${i}`, 'random-name button', ['guest-slot', 'slots'], ['setup-bot', 'setup-local-two']),
  ]),
  at(`${U}match-setup.ts`, 'control:button#m-play', 'primary play button', ['regular-rules', 'input-free', 'play-disabled', 'paused-resume'], ['setup-bot', 'setup-local-two', 'setup-local-two-conflict', 'setup-paused']),
  at(`${U}touch-sticks.ts`, 'control:button#react-btn', 'touch reaction opener', ['closed', 'open'], ['reaction-picker-touch']),
  at(`${C}reaction-wheel.ts`, 'control:create:button@mountReactionWheel', 'reaction slot', ['open', 'locked'], ['reaction-picker-touch']),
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
  at(`${U}onboarding.ts`, 'screen:m-onboard', 'onboarding screen', ['start', 'login', 'mail-sent', 'code-wrong', 'code-expired', 'default', 'editing-draft', 'tilt-pending', 'tilt-denied'], ['onboarding']),
  at(`${U}onboarding.ts`, 'control:button#ob-new', 'new-profile choice', ['start'], ['onboarding']),
  at(`${U}onboarding.ts`, 'control:button#ob-login', 'login choice', ['start'], ['onboarding']),
  at(`${U}onboarding.ts`, 'control:input#ob-email', 'login email field', ['login'], ['onboarding']),
  at(`${U}onboarding.ts`, 'control:button#ob-login-send', 'send-link button', ['login'], ['onboarding']),
  at(`${U}onboarding.ts`, 'control:button#ob-login-back', 'login back button', ['login', 'mail-sent'], ['onboarding']),
  at(`${C}login-code.ts`, 'control:input.lc-input', 'sign-in code field', ['mail-sent', 'code-field', 'code-wrong', 'code-busy'], ['onboarding', 'account-code']),
  at(`${C}login-code.ts`, 'control:button~account.code.send', 'sign-in code button', ['mail-sent', 'code-field', 'code-busy'], ['onboarding', 'account-code']),
  at(`${U}onboarding.ts`, 'control:input#ob-name', 'name field', ['default', 'editing-draft'], ['onboarding']),
  at(`${U}onboarding.ts`, 'control:button#ob-rnd', 'random-name button', ['editing-draft'], ['onboarding']),
  at(`${U}onboarding.ts`, 'control:select#ob-country', 'country select', ['default'], ['onboarding']),
  at(`${U}onboarding.ts`, 'control:select#ob-start-lang', 'start language select', ['start'], ['onboarding']),
  at(`${U}onboarding.ts`, 'control:select#ob-lang', 'language select', ['default'], ['onboarding']),
  at(`${U}onboarding.ts`, 'control:button#ob-back', 'profile back button', ['default'], ['onboarding']),
  at(`${U}onboarding.ts`, 'control:button#ob-go', 'primary button', ['default'], ['onboarding']),

  // --- Profile ---
  at(`${U}profile.ts`, 'screen:m-profile', 'profile screen', ['settings', 'account', 'tabs-visible', 'no-level-head'], ['profile-settings', 'profile-tabs', 'profile-purist']),
  ...same(`${U}profile.ts`, 'ProfileTab', ['settings', 'account'], 'profile tab', 'profile-tabs'),
  at(`${U}profile.ts`, 'control:input#pf-name', 'name field', ['settings'], ['profile-settings']),
  at(`${U}profile.ts`, 'control:button#pf-rnd', 'random-name button', ['settings'], ['profile-settings']),
  at(`${U}profile.ts`, 'control:select#pf-country', 'country select', ['settings'], ['profile-settings']),
  at(`${U}profile.ts`, 'control:select#pf-board-profile', 'leaderboard profile select', ['board-picker', 'board-loading', 'board-error'], ['profile-board', 'profile-board-loading', 'profile-board-error']),
  at('src/ui/contracts/board.ts', 'state:BoardView.status.off', 'leaderboard status', ['board-signed-out'], ['profile-board-signed-out']),
  at('src/ui/contracts/board.ts', 'state:BoardView.status.loading', 'leaderboard status', ['board-loading'], ['profile-board-loading']),
  at('src/ui/contracts/board.ts', 'state:BoardView.status.ready', 'leaderboard status', ['board-visible', 'board-hidden'], ['profile-board', 'profile-board-hidden']),
  at('src/ui/contracts/board.ts', 'state:BoardView.status.error', 'leaderboard status', ['board-error'], ['profile-board-error']),

  // --- Settings ---
  at(`${C}fullscreen-offer.ts`, 'control:button#fullscreen-decline', 'decline fullscreen offer', ['shown', 'declined'], ['fullscreen-offer']),
  at(`${C}fullscreen-offer.ts`, 'control:button#fullscreen-accept', 'accept fullscreen offer', ['shown', 'accepted'], ['fullscreen-offer']),
  at(`${U}settings.ts`, 'screen:m-settings', 'settings screen', ['default', 'eight-languages', 'locale-review'], ['settings-default', 'settings-eight-languages', 'settings-locale-review']),
  at(`${U}settings.ts`, 'control:button#settings-admin', 'button', ['admin'], ['settings-admin']),
  at(`${U}settings.ts`, 'control:button#settings-credits', 'button, opens the credits (#1233)', ['default'], ['settings-default']),
  at(`${U}settings.ts`, 'control:button#settings-tilt-calibrate', 'button', ['tilt-permission'], ['settings-tilt-permission']),
  at(`${U}settings.ts`, 'control:create:button@renderSettings', 'device chips', ['paused-participants'], ['settings-paused-participants']),
  // The owner of the binding editor (#838): real key capture on the Input tab; every editor state has its own frame in settings-input-bindings.
  at(`${U}settings-bindings.ts`, 'ui-module', 'binding editor owner in Settings → Input', ['tab-input-bindings'], ['settings-default']),

  // --- Credits ---
  at(`${U}credits.ts`, 'screen:m-credits', 'credits screen', ['default'], ['credits']),
  at(`${C}link-icon.ts`, 'ui-module', 'link icon module', ['default'], ['credits']),
  at(`${C}link-icon.ts`, 'control:a.link-icon', 'credits link icon', ['default'], ['credits']),

  // --- Imprint and privacy (#1378) ---
  at('src/ui/legal/links.ts', 'control:a', 'imprint/privacy link', ['de', 'en', 'es'], ['legal-links']),
  at('src/ui/legal/render.ts', 'control:a', 'link in the legal text (mailto, tel)', ['imprint-de'], ['legal-page']),
  ...(['control:a', 'control:a.legal-home', 'control:a.legal-lang'] as const).map(id => at('src/ui/legal/pages.ts', id, 'legal page link', ['imprint-de', 'privacy-de', 'imprint-en', 'privacy-en', 'phone-320'], ['legal-page'])),
  at('src/ui/legal/pages.ts', 'state:LegalKind.imprint', 'legal page kind', ['imprint-de', 'imprint-en'], ['legal-page']),
  at('src/ui/legal/pages.ts', 'state:LegalKind.privacy', 'legal page kind', ['privacy-de', 'privacy-en', 'phone-320'], ['legal-page']),
  ...(['state:LegalLang', 'registry:LEGAL_PAGES'] as const).flatMap(id => [
    at('src/ui/legal/pages.ts', `${id}.de`, 'legal page language', ['imprint-de', 'privacy-de'], ['legal-page']),
    at('src/ui/legal/pages.ts', `${id}.en`, 'legal page language', ['imprint-en', 'privacy-en', 'phone-320'], ['legal-page']),
  ]),

  // --- 404 ---
  at(`${U}not-found.ts`, 'screen:m-notfound', '404 screen', ['default'], ['not-found']),

  // --- News (menu panel, icon, overlay) ---
  at(`${U}main-menu.ts`, 'control:button#m-news-icon', 'dock icon', ['news-icon-badge', 'news-loading', 'news-account-count'], ['home-news', 'home-news-loading', 'home-news-account']),
  at(`${U}news.ts`, 'screen:m-news', 'news screen', ['default', 'newest-post', 'long-post', 'short-post'], ['news', 'news-newest', 'news-long', 'news-short']),
  at(`${U}news.ts`, 'control:button#m-news-prev', 'button', ['prev-disabled', 'default'], ['news', 'news-steps']),
  at(`${U}news.ts`, 'control:button#m-news-next', 'button', ['next-disabled', 'default'], ['news', 'news-newest', 'news-steps']),
  at('src/data/news.ts', 'registry:NEWS.hello-world', 'news entry', ['oldest-post'], ['news']),
  at('src/data/news.ts', 'registry:NEWS.v0-11-0', 'news entry', ['oldest-post'], ['news']),
  at('src/data/news.ts', 'registry:NEWS.v0-12-0', 'news entry', ['oldest-post'], ['news']),
  at('src/data/news.ts', 'registry:NEWS.v0-13-0', 'news entry', ['oldest-post'], ['news']),
  at('src/data/news.ts', 'registry:NEWS.v0-14-0', 'news entry', ['oldest-post'], ['news']),
  at('src/data/news.ts', 'registry:NEWS.v0-15-0', 'news entry', ['oldest-post'], ['news']),
  at('src/data/news.ts', 'registry:NEWS.v0-16-0', 'news entry', ['oldest-post'], ['news']),
  at('src/data/news.ts', 'registry:NEWS.gold-moves-to-server', 'news entry', ['oldest-post'], ['news']),
  at('src/data/news.ts', 'registry:NEWS.v0-17-0', 'news entry', ['oldest-post'], ['news']),
  at('src/data/news.ts', 'registry:NEWS.v0-18-0', 'news entry', ['oldest-post'], ['news']),
  at('src/data/news.ts', 'registry:NEWS.v0-19-0', 'news entry', ['oldest-post'], ['news']),
  at('src/data/news.ts', 'registry:NEWS.v0-20-0', 'news entry', ['newest-post'], ['news-newest']),
  at('src/ui/markdown.ts', 'control:a', 'markdown link', ['default'], ['news']),

  // --- Wardrobe and shop ---
  at(`${U}inventory.ts`, 'screen:m-inventory', 'wardrobe screen', ['owned', 'equipped', 'locked-preview', 'inside-stays-open', 'outside-closes', 'close-x', 'sheet-ribbon', 'sheet-close', 'sheet-gold', 'sheet-chips', 'sheet-worn', 'sheet-owned', 'sheet-locked', 'bar-level-lock', 'sheet-rarity-help', 'header-opens-legend'], ['wardrobe-owned', 'wardrobe-preview-purchase', 'wardrobe-dismiss', 'wardrobe-sheet', 'wardrobe-variant-bar', 'wardrobe-rarity-help']),
  at(`${U}inventory.ts`, 'control:button#inv-buy', 'buy bar button', ['purchase-confirm', 'affordable', 'unaffordable', 'seasonal-in-season', 'seasonal-out-of-season', 'footer-not-owned', 'footer-affordable', 'footer-too-expensive', 'footer-owned', 'footer-equipped', 'needs-connection', 'buy-pending'], ['wardrobe-needs-connection', 'wardrobe-buy-pending', 'wardrobe-preview-purchase', 'wardrobe-in-season', 'wardrobe-out-of-season', 'wardrobe-footer-states']),
  at('src/ui/item-foot-model.ts', 'state:FootAction.buy', 'footer primary action', ['footer-affordable'], ['wardrobe-footer-states']),
  at('src/ui/item-foot-model.ts', 'state:FootAction.equip', 'footer primary action', ['footer-owned'], ['wardrobe-footer-states']),
  at('src/ui/item-foot-model.ts', 'state:FootAction.equipped', 'footer primary action', ['footer-equipped'], ['wardrobe-footer-states']),
  at('src/ui/item-foot-model.ts', 'state:FootAction.blocked', 'footer primary action', ['footer-too-expensive'], ['wardrobe-footer-states']),
  at(`${U}inventory.ts`, 'control:button#inv-no', 'buy bar button', ['cancel', 'focus-returns-to-tile'], ['wardrobe-preview-purchase']),
  at('src/ui/cosmetic-tiles.ts', 'control:button.inv-sw', 'variant swatch (wardrobe bar, shop group)', ['bar-worn', 'bar-owned', 'bar-locked', 'colour-choice'], ['wardrobe-variant-bar', 'shop-variants-bought']),
  // The scanner numbers same-class buttons in source order: bare = item tile (incl. the Random tiles), @2 = the none tile.
  at(`${U}inventory.ts`, 'control:button.inv-main', 'item tile', ['owned', 'equipped', 'locked-preview', 'random-ball', 'tile-worn', 'tile-owned', 'tile-locked', 'tile-random'], ['wardrobe-owned', 'wardrobe-preview-purchase', 'wardrobe-random-ball', 'wardrobe-tile-states']),
  at(`${U}inventory.ts`, 'control:button.inv-main@2', 'item tile (none)', ['none-tile'], ['wardrobe-owned']),
  at('src/ui/cosmetic-tiles.ts', 'registry:CATEGORY_TABS.*computed', 'category order', ['chip-order'], ['wardrobe-categories']),
  at(`${U}shop.ts`, 'screen:m-shop', 'shop screen', ['featured-tab', 'seasonal-tab', 'sets-chip', 'sets-chip-absent', 'tab-color', 'all-bought', 'rarity-help', 'rarity-header', 'needs-connection', 'buy-pending', 'set-buy-pending'], ['shop-featured-in-season', 'shop-seasonal-in-season', 'shop-sets', 'shop-sets-out-of-season', 'shop-cat-color', 'shop-empty', 'shop-rarity-help', 'shop-needs-connection', 'shop-buy-pending', 'shop-sets-buy-pending']),
  at(`${U}shop.ts`, 'control:button.shopitem', 'shop tile', ['seasonal-offer', 'season-label', 'countdown', 'new-release', 'winter-absent', 'variants-bought', 'fully-owned-absent', 'selected-tile', 'rarity-selected'], ['shop-rarity-help', 'shop-featured-in-season', 'shop-seasonal-in-season', 'shop-featured-out-of-season', 'shop-cat-eye-line', 'shop-selected']),
  at(`${U}shop.ts`, 'control:button#shop-buy', 'buy button in the footer', ['footer-buy', 'too-expensive', 'colour-choice', 'needs-connection', 'buy-pending'], ['shop-selected', 'shop-too-expensive', 'shop-variants-bought', 'shop-needs-connection', 'shop-buy-pending']),
  at(`${U}shop.ts`, 'control:button.shopitem@2', 'set card (#1282)', ['set-cards', 'set-part-owned', 'set-price', 'set-selected', 'set-bought', 'set-complete', 'set-too-expensive'], ['shop-sets', 'shop-sets-complete', 'shop-sets-too-expensive']),
  at(`${U}shop.ts`, 'control:button#shop-buy@2', 'set buy button in the footer', ['set-selected', 'set-bought', 'set-too-expensive', 'set-buy-pending'], ['shop-sets', 'shop-sets-too-expensive', 'shop-sets-buy-pending']),
  ...['santa', 'elf'].map(id => at('src/data/cosmetic-sets.ts', `registry:COSMETIC_SETS.${id}`, 'cosmetic set', ['set-cards', 'set-price'], ['shop-sets'])),

  // --- Registries: one state per member in the registry case ---
  at('src/data/colors.ts', 'state:Palette.material.gold', 'body material', ['Gold', 'Gold-purist'], ['canvas-gold']),
  at('src/data/colors.ts', 'state:Palette.material.snow', 'body material', ['snowman', 'snowman-purist'], ['canvas-winter']),
  ...members('src/data/colors.ts', ['registry:COLORS.*', 'registry:PALETTES.*', 'state:ColorName.*'], COLORS, 'colour', 'registry-colors'),
  ...members('src/data/colors.ts', ['registry:PATTERN_IDS.*'], PATTERN_IDS, 'body pattern', 'canvas-patterns'),
  ...members('src/config/balls.ts', ['registry:BALL_IDS.*'], BALLS, 'ball', 'registry-balls'),
  ...members('src/data/countries.ts', ['registry:COUNTRY_CODES.*'], COUNTRIES, 'country', 'registry-countries'),
  ...members('src/data/achievements.ts', ['registry:ACH.*'], ACHIEVEMENTS, 'achievement', 'registry-achievements'),
  // The text-free tier table under ACH (#1409, shared with the server): same ids, same case.
  ...members('src/data/achievement-tiers.ts', ['registry:ACH_TIERS.*'], ACHIEVEMENTS, 'achievement tier', 'registry-achievements'),
  ...members('src/profile/input-selection.ts', ['registry:INPUT_ORDER.*'], DEVICES, 'input device', 'registry-devices'),
  ...members('src/data/items.ts', ['registry:ITEM_SLOT_ORDER.*', 'state:ItemSlot.*'], SLOTS, 'item category', 'wardrobe-categories'),
  // ITEMS/FREE_ITEMS are literal heads plus flatMap/spread producers: literals map by id, producers by the runtime-enumerated list.
  // One record per cosmetic (#1431): each maps to the registry states of the items it stands for, so a new record needs no line here.
  ...COSMETICS.map(r => r.kind === 'ball' ? at(RECORDS, `registry:COSMETICS.${r.id}`, 'ball', [r.id], ['registry-balls'])
    : r.kind === 'color' ? at(RECORDS, `registry:COSMETICS.${r.id}`, 'colour', [r.id.slice('color:'.length)], ['registry-colors'])
      : at(RECORDS, `registry:COSMETICS.${r.id}`, 'item', recordItemIds(r), ['registry-items'])),
  ...[...new Set(recordsOf('part', 'variant').flatMap(r => (r.tints ? [r.tints] : [])))].map(table =>
    at(RECORDS, `state:TintTable.${table}`, 'variant tint table', recordsOf('part', 'variant').filter(r => r.tints === table).flatMap(recordItemIds).filter(id => id.includes(':')), ['registry-items'])),
  ...([[5, 'headband:gold'], [10, 'cap:gold'], [15, 'wizard:gold'], [20, 'crown:gold']] as const).map(([lvl, id]) => at('src/data/level-rewards.ts', `registry:MILESTONE_ITEMS.${lvl}`, 'item', [id], ['registry-items'])),
  at('src/data/items.ts', 'registry:ITEMS.*computed', 'item producer', ['computed-producers'], ['registry-items']),
  // The release table only feeds the Featured "New in version" section (#1061).
  at('src/data/items.ts', 'registry:FREE_ITEMS.bumps', 'item', ['bumps'], ['registry-items']),
  at('src/data/items.ts', 'registry:FREE_ITEMS.*computed', 'item producer', ['computed-producers'], ['registry-items']),
  // Hair tint variants shared by hair and moustache items (colors.ts): shown as registry-items tint states.
  ...['fill', 'edge'].map(k => at('src/data/colors.ts', `registry:HAIR_BASE.${k}`, 'hair tint', ['hair-tint:base'], ['registry-items'])),
  ...HAIR_TINTS.map(tint => at('src/data/colors.ts', `registry:HAIR_TINTS.${tint}`, 'hair tint', [`hair-tint:${tint}`], ['registry-items'])),

  // --- account, admin, replays, online ---
  ...account4(),
  ...t5(),
  exclusion('src/ui/components/logo.ts#registry:SPIN.kick', 'Logo spin physics constant (kick impulse); changes motion speed only, no distinct visual state.'),
  exclusion('src/ui/components/logo.ts#registry:SPIN.max', 'Logo spin physics constant (angular speed cap); changes motion speed only, no distinct visual state.'),
  exclusion('src/ui/components/logo.ts#registry:SPIN.friction', 'Logo spin physics constant (damping); changes motion speed only, no distinct visual state.'),
  // --- Phase A: reconciliation with the Konto tab, the stats screen and the danger link ---
  at(`${U}stats.ts`, 'screen:m-stats', 'stats screen', ['stats', 'achievements'], ['stats-stats', 'stats-achievements']),
  at(`${C}achievement-row.ts`, 'ui-module', 'achievement row', ['row-locked', 'row-in-progress', 'row-done'], ['stats-achievement-rows']),
  // #1406: the claim button, the tier amounts and the unpaid lifetime-gold row.
  at(`${C}achievement-row.ts`, 'control:button.ach-claim', 'achievement claim button', ['row-claimable', 'claimed', 'claim-focus', 'pause-no-claim', 'claim-offline', 'no-gold', 'mixed-gold', 'unpaid-gold', 'next-tier-paid', 'next-tier-unpaid', 'reward-offline', 'reward-pending', 'reward-pending-offline'], ['stats-achievement-claim', 'stats-achievement-claim-offline', 'stats-achievement-no-gold']),
  at('src/data/economy.ts', 'registry:ACH_TIER_GOLD.*computed', 'achievement tier gold', ['row-claimable', 'tier-gold'], ['stats-achievement-claim']),
  at('src/data/economy.ts', 'registry:ACH_UNPAID.goldearned', 'unpaid achievement', ['unpaid'], ['stats-achievement-claim']),
  at(`${U}main-menu.ts`, 'screen:m-step1', 'achievement claim badge', ['claims-open', 'claims-none'], ['home-ach-claims', 'home-ach-claims-none']),
  at(`${C}achievement-icons.ts`, 'ui-module', 'achievement glyphs', [...ACHIEVEMENTS], ['registry-achievements']),
  at(`${U}stats.ts`, 'state:StatsTab.stats', 'stats tab', ['stats'], ['stats-stats']),
  at(`${U}stats.ts`, 'state:StatsTab.ach', 'stats tab', ['achievements'], ['stats-achievements']),
  at(`${U}stats.ts`, 'state:StatsFrom.menu', 'stats origin', ['from-menu'], ['stats-origin']),
  at(`${U}stats.ts`, 'control:select#pf-achfilter', 'achievement filter', ['filter-all', 'filter-done', 'filter-progress', 'filter-locked', 'filter-empty'], ['stats-achievement-filter', 'stats-achievement-filter-empty']),
  at(`${U}stats.ts`, 'state:StatsFrom.pause', 'stats origin', ['from-pause'], ['stats-origin']),
  at(`${C}confirm.ts`, 'control:button~ ', 'danger link', ['link', 'cancelled'], ['feedback-danger-link']),
  at(`${C}confirm.ts`, 'control:button~screens.common.cancel', 'danger cancel button', ['box-open', 'cancelled'], ['feedback-danger-link']),
  at(`${C}confirm.ts`, 'control:button~ @2', 'danger final button', ['box-open', 'final-ready'], ['feedback-danger-link']),
  at(`${U}online-status.ts`, 'control:input#os-url-box', 'readonly field', ['host-waiting'], ['online-status-views']),
  at(`${U}online-status.ts`, 'control:button#os-copy', 'button', ['host-waiting'], ['online-status-views']),
  at('src/ui/context.ts', 'state:SessionQuery.menuMode.start', 'menu mode', ['account-nudge-shown', 'regular-rules'], ['home-account-signed-out', 'setup-bot']),
  at('src/ui/context.ts', 'state:SessionQuery.menuMode.pause', 'menu mode', ['paused-resume'], ['setup-paused']),
  at('src/ui/labels.ts', 'registry:DEV_LABEL.wasd', 'device label', ['wasd'], ['registry-devices']),
  at('src/ui/labels.ts', 'registry:DEV_LABEL.arrows', 'device label', ['arrows'], ['registry-devices']),
  // Prices are computed inside the central bands; the legend exercises every registry member.
  ...['pebble', 'shell', 'starfish', 'pearl'].map(rarity => at('src/data/rarity.ts', `registry:RARITIES.${rarity}`, 'rarity tier', [`rarity-${rarity}`], ['shop-rarity-help'])),
  ...SLOTS.map(slot => {
    const category = slot === 'headShape' ? 'hair' : slot;
    return at('src/data/rarity.ts', `registry:SLOT_STEP.${slot}`, 'slot price in the shop', [`offer-${category}`], [`shop-cat-${category}`]);
  }),
  ...['ball', 'color'].map(kind => at('src/data/rarity.ts', `registry:KIND_STEP.${kind}`, 'kind price in the shop', [`offer-${kind}`], [`shop-cat-${kind}`])),
  ...COLORS.map(name => at('src/data/rarity.ts', `registry:COLOR_TIER.${name}`, 'body colour price tier', [`${FREE_COLOR_NAMES.includes(name) ? 'free' : 'price'}:${name}`], ['wardrobe-colors'])),
  ...['base', 'blau', 'grün', 'braun', 'lila'].map(name => at('src/data/rarity.ts', `registry:COLOR_TIER.${name}`, 'eye variant price tier', ['offer-eyes'], ['shop-cat-eyes'])),
  ...['schwarz', 'blond', 'rot', 'grau', 'rosa'].map(name => at('src/data/rarity.ts', `registry:COLOR_TIER.${name}`, 'hair variant price tier', ['offer-hair'], ['shop-cat-hair'])),
  ...['silber', 'roségold'].map(name => at('src/data/rarity.ts', `registry:COLOR_TIER.${name}`, 'metal variant price tier', ['offer-neck'], ['shop-cat-neck'])),
  ...['gelb', 'weiß'].map(name => at('src/data/rarity.ts', `registry:COLOR_TIER.${name}`, 'glasses variant price tier', ['offer-eye-line'], ['shop-cat-eye-line'])),
  at('src/data/rarity.ts', 'registry:COLOR_TIER.gold', 'unsold level gold', ['bar-level-lock'], ['wardrobe-variant-bar']),
  ...FREE_COLOR_NAMES.map(name => at('src/data/colors.ts', `registry:FREE_COLORS.${name}`, 'colour tier', [`free:${name}`], ['wardrobe-colors'])),
  ...['play', 'lobby'].map(from => exclusion(`${U}online-status.ts#state:OnlineStatusOrigin.${from}`, 'Search origin recorded by openFrom(); it only selects the screen the direct-entry Back returns to (m-sub or m-online). The status markup is identical for every origin.')),
  ...['shown', 'covered', 'closed'].map(state => exclusion(`src/ui/contracts/leaderboard.ts#state:LeaderboardScreenState.${state}`, 'Where the open leaderboard screen is, read by the leaderboard service on every background reload (#1438); it only decides whether the reload runs, skips or ends. It has no markup: the screen renders the same view in every state.')),
  ...['profile', 'play', 'direct'].map(from => exclusion(`src/ui/context.ts#state:LeaderboardFrom.${from}`, 'Opener remembered by the leaderboard screen; it only selects where Back returns (closeParent and the direct-entry fallback). The leaderboard markup is identical for every opener.')),
  ...['step1', 'step2', 'tour'].map(from => exclusion(`src/ui/context.ts#state:ProfileFrom.${from}`, 'Opener recorded by showProfile(); it only selects the screen Close returns to and the leave side effects. The profile markup is identical for every opener.')),
  ...['tour', 'onboarding', 'profile', 'tournamentSetup', 'settings', 'onlineLobby', 'matchSetup'].map(owner => exclusion(`src/ui/menu-nav.ts#state:ChipOwner.${owner}`, 'Return value of chipOwner() choosing which owning screen re-renders after a chip click. Chip markup is identical in every owner and is shown by that owner\'s own case.')),
  ...['menu', 'overlay'].map(group => exclusion(`src/ui/router.ts#state:ScreenGroup.${group}`, 'Router grouping that decides which sibling panel is hidden on show(); it has no markup, and every panel is covered by its own screen case.')),
  ...['5', '10', '15', '21', '25'].map(target => exclusion(`src/data/economy.ts#registry:SET_EXTRA_BY_TARGET.${target}`, 'Gold bonus per set target read by profile/economy.ts setExtraFor(); the UI renders only the computed award totals of the game-over screen, never this table.')),
  exclusion('src/data/economy.ts#registry:BOT_FACTOR.*computed', 'Gold multiplier per bot level read by profile/economy.ts; the UI renders only the computed award totals of the game-over screen, never this table.'),
  exclusion('src/ui/components/logo.ts#registry:SPIN.stop', 'Logo spin physics constant (rest threshold); changes motion speed only, no distinct visual state.'),
  // Label lists moved into ui/text-keys.ts so their text keys are checked; each list is still rendered by its screen.
  ...(['accounts', 'devices', 'storage'] as const).map(group => at('src/ui/text-keys.ts', `registry:ADMIN_FIELDS.${group}`, 'admin figure rows', [group], ['admin-figures'])),
  ...['gimmicks', 'clouds', 'sun', 'sea', 'shadows', 'particles', 'fps'].map(flag => at('src/ui/text-keys.ts', `registry:FX_FLAG_ORDER.${flag}`, 'settings effect chip', ['tab-display'], ['settings-default'])),
  ...['bot', 'quick', 'host'].map(action => at('src/ui/text-keys.ts', `registry:EVENT_ACTIONS.${action}`, 'weekly event start button', ['supported'], ['weekly-event-supported'])),
  at('src/ui/text-keys.ts', 'registry:EVENT_ACTIONS.retry', 'weekly event start button', ['unsupported'], ['weekly-event-unsupported']),
  ...['rarity', 'season', 'cosmeticSet', 'inventoryCategory', 'headShape', 'itemPart', 'variant', 'ball', 'diff', 'setupSpeed', 'fxFlag', '*computed', 'visitMode', 'accountStatus', 'accountStatusHint', 'eventAction', 'questGoal', 'questHelp', 'questModifier']
    .map(name => exclusion(`src/ui/text-keys.ts#registry:TEXT_KEY_FAMILIES.${name}`, 'Test-only list of runtime-built text key families read by tests/unit/i18n/dynamic-keys.test.ts; it renders nothing, and each key is shown by the case of the screen that calls its builder.')),
  // Wardrobe Sets tab (#1282): the chip, the set card and its Wear set button.
  at(`${U}inventory.ts`, 'control:button[data-part=set: ]', 'wear set button (#1282)', ['set-worn'], ['wardrobe-sets']),
];

const kase = (id: string, ...states: string[]): CaseDecl => ({ id, states });
/**
 * Node-readable mirror of the browser manifest's cases (case modules import browser-only code).
 * tests/unit/ui-library/case-mirror.test.ts fails `pnpm test` on any drift from the manifest;
 * the catalog also shows drift as a gap at load.
 */
export const caseDecls: readonly CaseDecl[] = [
  kase('icon-set', ...ICON_SHEET_STATES),
  kase('icon-ink-comparison', 'selected-chip-a', 'selected-chip-b', 'selected-chip-c', 'control-hint-a', 'control-hint-b', 'control-hint-c', 'night-panel-a', 'night-panel-b', 'night-panel-c'),
  kase('home-pad-navigation', 'pad-focus', 'pointer-focus', 'toolbar-pad-focus', 'pad-history-event', 'pad-history-most'),
  ...QUEST_HELP_KINDS.map(kind => kase(`quests-help-${kind}`, 'closed', 'open')),
  ...['badge', 'claims', 'all-done', 'pending', 'no-profile', 'unknown', 'purist', 'long-name', 'nudge'].map(state => kase(`quests-home-${state}`, state)),
  kase('quests-icons', ...QUEST_ICON_NAMES), kase('quests-saving-marks', 'clock', 'hourglass', 'dots'),
  kase('quests-home', 'entry'), kase('quests-pause', 'entry', 'open', 'period-tabs', 'corner-close', 'closed'),
  ...['daily', 'weekly'].flatMap(period => ['open', 'in-progress', 'claimable', 'complete-pending', 'credited'].flatMap(phase => ['desktop', 'mobile'].map(size => kase(`quests-${period}-${phase}-${size}`, phase)))),
  ...['loading', 'error-retry', 'unsupported', 'no-profile', 'reset-archived', 'purist', 'custom-long', 'participants', 'goal-updated', 'normal-names', 'countdown-daily', 'countdown-daily-red', 'countdown-weekly', 'countdown-weekly-red', 'claim-offline'].map(state => kase(`quests-${state}`, state)),

  { id: 'online-event-status', states: ['event-search', 'event-no-opponent', 'event-found'] },
  { id: 'online-event-bar', states: ['event-background', 'event-accept'] },
  { id: 'online-event-end', states: ['event-rematch'] },
  { id: 'online-event-end-expired', states: ['event-new-week'] },
  ...['supported', 'unsupported', 'probing', 'error', 'compound', 'boundary', 'no-profile', 'purist', 'mismatch'].map(state => ({ id: `weekly-event-${state}`, states: state === 'supported' ? [state, 'difficulty-0', 'difficulty-1', 'difficulty-2'] : [state] })),
  // foundations, controls and Settings
  kase('chips-basic', 'normal', 'selected', 'native-disabled', 'keyboard'), kase('chips-locked', 'locked', 'selected'),
  kase('chips-colors', 'color', 'random', 'native-disabled'),
  kase('controls-compact', 'buttons', 'chips', 'tabs', 'switch', 'help-button', 'close-x', 'range-number', 'swatches', 'long-label', 'select', 'select-focus', 'select-long', 'select-320'),
  kase('toggle-switch', 'off', 'on', 'focus-off', 'focus-on', 'pressed', 'disabled-off', 'disabled-on', 'locale-en'),
  kase('dropdown', 'closed', 'open', 'selected', 'disabled', 'long-list', 'long-label', 'with-icons', 'with-icons-open'),
  kase('settings-fullscreen', 'supported', 'active', 'unsupported', 'standalone-supported', 'standalone-unsupported'), kase('fullscreen-offer', 'shown', 'accepted', 'declined', 'unsupported', 'active', 'standalone-supported', 'standalone-unsupported', 'deferred-supported', 'deferred-unsupported'),
  kase('settings-input-bindings', ...BINDING_STATES),
  kase('tab-row', 'first-active', 'second-active', 'focus-inactive', 'focus-active', 'locale-en', 'three-tabs'),
  kase('chip-row', 'first-active', 'second-active', 'scrolling', 'keyboard', 'narrow-320'),
  kase('icon-tooltip', 'closed', 'hover', 'focus', 'locked', 'escape', 'touch-dismissed', 'beside'),
  kase('help-tip', 'closed', 'hover', 'sticky', 'outside-click', 'keyboard-activate', 'escape'), kase('help-tip-upward', 'upward'),
  kase('legal-page', 'imprint-de', 'privacy-de', 'imprint-en', 'privacy-en', 'phone-320'), kase('legal-links', 'de', 'en', 'es'),
  kase('settings-default', 'default', 'tab-input', 'tab-display', 'tab-sound', 'purist-help', 'tab-input-bindings'), kase('settings-tilt-permission', 'tilt-permission'), kase('settings-paused-participants', 'paused-participants'), kase('settings-admin', 'admin'), kase('settings-eight-languages', 'eight-languages'), kase('settings-locale-review', 'locale-review'), kase('settings-purist', 'purist'),
  kase('canvas-hud', 'settled-score', 'completed-and-unplayed-sets', 'accessibility-description'),
  kase('foundation-headings', 'page-title', 'display-head', 'section-label', 'credits-live'),
  kase('foundation-text', 'row-label', 'body-paragraph'), kase('foundation-links', 'external-anchor', 'keyboard-focus'),
  kase('foundation-buttons', 'primary', 'chip', 'native-disabled', 'aria-disabled'), kase('foundation-tabs', 'tab-on', 'tab-off'),
  kase('foundation-icons', 'settings-cog', 'inherited-ink-dark', 'named-mark'), kase('foundation-mode-icons', 'bot', 'bots', '2p', 'tournament', 'online', 'weekly', 'custom'), kase('foundation-fields', 'text-field', 'range-field', 'disabled-field'),
  kase('foundation-range-number', 'volume', 'tilt', 'locale-en'),
  kase('foundation-selection', 'selected', 'unselected', 'locked-group'), kase('foundation-layout', 'row', 'actions-bar', 'wrapping-row'),
  kase('foundation-motion', 'animated', 'reduced-motion'), kase('feedback-toast', 'text-toast', 'achievement-toast', 'reward-toast', 'claimed-toast', 'warning-toast', 'purchase-toast', 'quest-toast', 'needs-connection-toast', 'stale-quote-toast', 'out-of-season-toast', 'not-booked-toast', 'three-stacked', 'queue-draining', 'dismissed'),
  kase('feedback-spinner', 'boot-screen', 'in-game-overlay', 'announced-line', 'ball-hidden'),
  kase('feedback-start-wait', 'waiting', 'input-blocked'),
  kase('feedback-confirm', 'idle', 'armed-countdown', 'confirm-ready'),
  kase('feedback-danger-link', 'link', 'box-open', 'final-ready', 'cancelled'),
  // home
  kase('home-guest', 'profile-guest', 'inventory-locked', 'shop-hidden', 'gold-hidden', 'account-hidden'),
  kase('home-locale-review', 'locale-review', 'label-fit'),
  kase('home-gold-pending', 'gold-pending'), kase('home-ach-claims', 'claims-open'), kase('home-ach-claims-none', 'claims-none'),
  kase('home-history-empty', 'history-empty'),
  kase('home-history-full', 'history-full'),
  kase('home-history-locked', 'history-locked'),
  kase('home-profile', 'profile-active', 'inventory-unlocked', 'shop-visible', 'quick-icons', 'gold-chip', 'version-above-logo', 'purist-label-hidden', 'duo-browser-landscape'),
  kase('home-purist', 'purist-dock-reduced', 'account-nudge-suppressed', 'gold-hidden', 'purist-label'),
  kase('home-event', 'event-chip'),
  kase('home-account-signed-out', 'account-signed-out', 'account-nudge-shown', 'account-nudge-dismissed'),
  kase('home-account-signed-in', 'account-signed-in'),
  // mode select and setup
  kase('mode-select', 'all-modes', 'event-banner', 'bot', 'bots', '2p', 'tournament', 'online-card'), kase('online-card', 'default'), kase('online-card-lookup', 'lookup-pending'), kase('online-card-signed-out', 'signed-out'), kase('online-card-accounts-off', 'accounts-off'), kase('online-card-unreachable', 'unreachable', 'retried'), kase('online-card-offline', 'offline'), kase('online-card-search-running', 'search-running'), kase('mode-select-two-player-locked', '2p-locked', 'no-event'),
  kase('setup-bot', 'bot', 'profile-slot', 'guest-slot', 'regular-rules', 'setup-flow', 'close-x'), kase('setup-bots', 'bots'),
  kase('setup-local-two', 'local-two', 'slots', 'input-free', 'input-dropdown', 'input-open'), kase('setup-local-two-conflict', 'input-conflict', 'play-disabled'),
  kase('setup-tournament-match', 'tournament-match'), kase('setup-custom-rules', 'custom-rules', 'points-open', 'gravity-open', 'locked-controls'),
  kase('setup-paused', 'paused-resume', 'locked-hint', 'close-to-pause', 'custom-locked'),
  kase('setup-vs-bot-names', 'vs-name-line', 'vs-detail-line'), kase('setup-vs-two-names', 'vs-two-names'),
  kase('tournament-setup', 'default', 'populated', 'long-names', 'setup-flow', 'turbo'),
  kase('onboarding', 'start', 'login', 'mail-sent', 'code-wrong', 'code-expired', 'default', 'editing-draft', 'tilt-pending', 'tilt-denied'),
  // profile, credits, wardrobe, shop
    kase('profile-settings', 'settings', 'tabs-hidden', 'delete-group', 'delete-left', 'next-milestone'), kase('profile-tabs', 'tabs-visible', 'settings', 'account'),
  kase('profile-purist', 'no-level-head', 'no-stats-button'),
  kase('profile-board', 'board-visible', 'board-picker'), kase('profile-board-hidden', 'board-hidden'), kase('profile-board-loading', 'board-loading'), kase('profile-board-error', 'board-error'), kase('profile-board-signed-out', 'board-signed-out'),
  kase('profile-rank', 'default', 'focus'),
  kase('stats-stats', 'stats', 'tabs-visible'), kase('stats-icons', ...STAT_ICON_NAMES.map(n => `icon-${n}`), ...STAT_NAMES.map(n => `stat-${n}`), ...STAT_GROUP_NAMES.map(n => `group-${n}`), 'groups'), kase('stats-achievements', 'achievements', 'tab-switch'), kase('stats-achievement-rows', 'row-locked', 'row-in-progress', 'row-done'),
  kase('stats-achievement-no-gold', 'no-gold', 'mixed-gold', 'unpaid-gold', 'next-tier-paid', 'next-tier-unpaid', 'reward-offline', 'reward-pending', 'reward-pending-offline'),
  kase('stats-achievement-claim', 'row-claimable', 'tier-gold', 'unpaid', 'claimed', 'claim-focus', 'pause-no-claim'), kase('stats-achievement-claim-offline', 'claim-offline'), kase('stats-purist', 'no-achievements-tab', 'ach-request-falls-back'),
  kase('stats-seasonal-wardrobe', 'seasonal-excluded'),
  kase('stats-origin', 'from-menu', 'from-pause'),
  kase('stats-achievement-filter', 'filter-all', 'filter-done', 'filter-progress', 'filter-locked'), kase('stats-achievement-filter-empty', 'filter-empty'),
  kase('profile-delete-confirm', 'idle', 'armed', 'ready', 'cancelled'),
  kase('credits', 'default'), kase('not-found', 'default'), kase('news', 'default', 'oldest-post', 'prev-disabled'), kase('news-newest', 'newest-post', 'next-disabled'), kase('news-steps', 'default'), kase('news-long', 'long-post'), kase('news-short', 'short-post'), kase('panel-short', 'short-body'), kase('panel-outside-tap', 'open', 'drag-from-board', 'outside-tap'), kase('panel-long', 'long-body'), kase('panel-no-title', 'no-title'), kase('panel-fade', 'fade-top', 'fade-mid', 'fade-end'), kase('panel-transition', 'open', 'opening', 'closing', 'dim-in', 'dim-out', 'reduced-motion'), kase('home-news', 'news-icon-badge'),
  kase('home-news-loading', 'news-loading'), kase('home-news-account', 'news-account-count'),
  kase('wardrobe-owned', 'owned', 'equipped', 'close-x', 'none-tile'),
  kase('wardrobe-dismiss', 'inside-stays-open', 'outside-closes'),
  kase('wardrobe-random-ball', 'random-ball'),
  kase('wardrobe-variant-bar', 'bar-open', 'bar-worn', 'bar-owned', 'bar-locked', 'bar-lock-price', 'bar-level-lock', 'cancel-label'),
  kase('wardrobe-needs-connection', 'needs-connection'), kase('wardrobe-buy-pending', 'buy-pending'),
  kase('wardrobe-preview-purchase', 'locked-preview', 'affordable', 'unaffordable', 'purchase-confirm', 'cancel', 'focus-returns-to-tile'),
  kase('wardrobe-footer-states', 'footer-equipped', 'footer-owned', 'footer-not-owned', 'footer-affordable', 'footer-too-expensive'),
  kase('wardrobe-categories', 'ball', 'color', 'chip-order', ...SLOTS),
  kase('wardrobe-snowman-owned', 'snow-marker', 'snowman-owned'),
  kase('wardrobe-snowman-hidden', 'snowman-hidden'),
  kase('wardrobe-colors', ...COLORS.map(name => (FREE_COLOR_NAMES.includes(name) ? `free:${name}` : `price:${name}`))),
  kase('wardrobe-tile-states', 'tile-worn', 'tile-owned', 'tile-locked', 'tile-random'),
  kase('wardrobe-rarity-help', 'sheet-rarity-help', 'header-opens-legend'), kase('wardrobe-sheet', 'sheet-ribbon', 'sheet-close', 'sheet-gold', 'sheet-chips', 'sheet-worn', 'sheet-owned', 'sheet-locked'),
  kase('wardrobe-in-season', 'seasonal-in-season'), kase('wardrobe-out-of-season', 'seasonal-out-of-season'),
  ...['in-season', 'out-of-season', 'owned'].map(state => kase(`wardrobe-present-${state}`, `present-${state}`)),
  kase('shop-featured-in-season', 'featured-tab', 'seasonal-chip', 'seasonal-apart', 'new-release', 'variants-bought', 'fully-owned-absent'),
  kase('shop-seasonal-in-season', 'seasonal-tab', 'seasonal-offer', 'season-label', 'countdown'),
  kase('shop-featured-out-of-season', 'featured-tab', 'new-release', 'winter-absent', 'seasonal-chip-absent', 'variants-bought', 'fully-owned-absent'),
  kase('shop-rarity-help', 'rarity-help', 'rarity-header', 'rarity-selected', 'rarity-pebble', 'rarity-shell', 'rarity-starfish', 'rarity-pearl'),
  kase('shop-selected', 'selected-tile', 'footer-buy'), kase('shop-needs-connection', 'needs-connection'), kase('shop-buy-pending', 'buy-pending'), kase('shop-sets-buy-pending', 'set-buy-pending'), kase('shop-too-expensive', 'too-expensive'),
  kase('shop-variants-bought', 'variants-bought', 'colour-choice'), kase('shop-empty', 'all-bought'),
  kase('shop-sets', 'sets-chip', 'set-cards', 'set-part-owned', 'set-price', 'set-selected', 'set-bought'), kase('shop-sets-complete', 'set-complete'),
  kase('shop-sets-too-expensive', 'set-too-expensive'), kase('shop-sets-out-of-season', 'sets-chip-absent'),
  ...['color', 'ball', 'hair', 'head-top', 'eyes', 'eye-line', 'mouth', 'neck', 'body'].flatMap(cat => {
    const own = cat === 'eye-line' ? ['variants-bought', 'fully-owned-absent'] : [];
    return [kase(`shop-cat-${cat}`, `tab-${cat}`, `offer-${cat}`, ...own), kase(`shop-cat-${cat}-out-of-season`, `tab-${cat}`, `offer-${cat}`, ...own)];
  }),
  // account, admin, replays, online
  kase('account-status', 'idle', 'signed-out', 'sent', 'error', 'invalid-link', 'wrong-browser', 'wrong-code', 'code-locked', 'code-expired', 'unavailable', 'rate-limited', 'cloud-deleted'),
  kase('account-sign-out-refused', 'save-choice-pending'),
  kase('account-code', 'code-field', 'code-wrong', 'code-locked', 'code-busy'),
  kase('account-session', 'anonymous', 'player', 'admin', 'disabled', 'invalid-link-form'),
  kase('account-form', 'send', 'resend', 'hidden'),
  kase('account-confirmation', 'pending-confirmation'), kase('account-busy', 'busy'),
  kase('account-deletion', 'request', 'sent', 'final', 'error', 'deleted', 'busy', 'hidden-signed-out'),
  kase('account-deletion-status', 'idle', 'sent', 'error', 'unavailable', 'rate-limited', 'deleted'),
  kase('account-save-status', 'disabled', 'signed-out', 'conflict', 'ready', 'pending', 'paused', 'device-bound', 'rate-limited', 'error', 'local-error'),
  kase('save-conflict', 'selection', 'confirm', 'tab'),
  kase('save-conflict-economy-live', 'selection', 'confirm'),
  kase('admin-accounts', 'ready', 'empty', 'last-page', 'idle', 'loading', 'error', 'denied'), kase('admin-tracking', 'recorded', 'zero', 'unavailable', 'older-server'), kase('admin-status', 'idle', 'loading', 'ready', 'error', 'denied'), kase('admin-figures', 'accounts', 'devices', 'storage', 'rooms', 'unavailable-value'),
  kase('leaderboard', 'off', 'signin', 'loading', 'error', 'empty', 'ready', 'outside', 'no-entry', 'unrated', 'tie', 'long-name'), kase('leaderboard-hidden', 'hidden'),
  kase('replays-empty', 'empty'), kase('replays-one', 'one'), kase('replays-long', 'long'), kase('replays-list', 'playable', 'offline-notice', 'refused-notice', 'delete-armed', 'delete-ready', 'delete-cancelled'),
  kase('replays-verdict', 'ok', 'checksum', 'invalid'), kase('replays-share-denied', 'clipboard-denied'),
  kase('replays-share-too-large', 'too-large'), kase('replays-share-try-later', 'try-later'),
  kase('replay-viewer', 'paused', 'playing', 'loading', 'seeked', 'marks'),
  kase('online-lobby', 'default', 'custom-rules', 'no-rewards-notice', 'join-disabled', 'join-ready'),
  kase('online-status-phases', 'idle', 'waiting', 'connecting', 'found', 'failed'),
  kase('online-status-failures', 'not-found', 'full', 'no-direct', 'version', 'closed', 'room-expired', 'queue-full', 'nobody', 'other', 'event-expired', 'event-unavailable', 'ranked', 'unreachable', 'signin'),
  kase('online-status-ranked', 'ranked-waiting', 'ranked-waiting-30', 'ranked-rated', 'ranked-unrated', 'ranked-rating-error'),
  kase('online-status-views', 'quick-searching', 'quick-alternatives', 'host-waiting', 'guest-connecting', 'found-host', 'found-guest'),
  kase('online-match-phases', 'idle', 'playing', 'paused-local', 'paused-remote', 'reconnecting', 'ended'),
  kase('online-pause-remote', 'menu', 'focus', 'held', 'can-end'),
  kase('online-end', 'rematch-available', 'rematch-requested', 'connection-lost', 'error-note', 'no-rewards-notice', 'ranked-no-rematch', 'ranked-rated'),
  kase('rating-change', 'gain', 'loss', 'first', 'provisional', 'pending', 'unrated', 'unknown'),
  kase('online-quick-bar', 'searching', 'found'),
  // chrome, online AFK and canvas
  kase('pause-overview', 'bot', '2p', 'bots', 'online', 'custom-rules', 'bo1', 'bo3', 'bo5', 'other-sets'),
  kase('pause-actions', 'give-up', 'leave', 'end-game', 'resume', 'close', 'settings', 'stats'), kase('pause-online', 'online-leave'),
  kase('tournament-running', 'title', 'pending', 'next', 'done', 'winner-loser', 'last-result', 'eliminated', 'abort', 'start', 'pad-focus'),
  kase('tournament-conflict', 'input-conflict', 'start-disabled'), kase('tournament-finished', 'finished', 'podium', 'stats-box', 'again', 'to-menu'),
  kase('tournament-abort-confirm', 'ask', 'countdown', 'back', 'start-hidden'),
  kase('tournament-double', 'losers-bracket', 'grand-final'),
  kase('tilt-hud', 'permission-visible', 'hidden', 'granted-hidden'),
  kase('game-over-buttons', 'bot', '2p', 'tournament', 'loser-wins', 'hidden-bots', 'hidden-online', 'hidden-running'),
  kase('game-over-awards', 'one-award', 'two-awards', 'streak', 'level-up', 'level-gold', 'milestone', 'progression-off', 'no-awards'),
  kase('menu-button', 'menu', 'in-match', 'close', 'hidden'), kase('touch-sticks', 'sticks', 'jump-button'), kase('reaction-picker-touch', 'closed', 'open', 'locked'),
  kase('control-hint', 'keyboard', 'gamepad', 'tilt', 'stick-jump', 'fixed-layout', 'off'),
  kase('navigation-leave', 'open', 'stay', 'leave', 'closed'), kase('menu-brand', 'home', 'behind-card', 'hidden'),
  kase('boot-error', 'alert'), kase('level-ring', 'empty', 'partial', 'large'), kase('board-hosts', 'narrow', 'default', 'wide', 'title-text'),
  kase('online-afk-warning', 'self', 'other', 'both', 'paused-owned', 'hidden'),
  kase('online-turn-unavailable', 'relay-unavailable'),
  kase('online-end-ranked', 'ranked-again'),
  kase('online-end-departure', 'departure-win', 'departure-loss'),
  kase('online-end-afk', 'scored-win', 'scored-loss', 'unscored-untouched', 'unscored-simultaneous'),
  kase('canvas-hud-live', 'zoom-announcement', 'set-announcement', 'message', 'reason', 'streak-line', 'score-pulse', 'ball-above', 'ball-above-rotated', 'ball-above-score', 'ball-safe-area', 'ball-in-view', 'ball-left-edge', 'ball-right-edge'),
  kase('canvas-daytimes', 'dawn', 'noon', 'afternoon', 'dusk', 'night', 'deepnight'),
  kase('canvas-beach', 'urchin', 'sand-dollar', 'hermit-walking', 'hermit-retracting', 'hermit-hidden', 'hermit-peeking', 'hermit-resumed', 'shells', 'clam-closed', 'clam-opening', 'clam-open', 'clam-pearl', 'clam-closing', 'starfish-resting', 'starfish-turning', 'starfish-settled', 'gimmicks-off'),
  kase('canvas-octopus', 'rising', 'waving', 'sinking', 'tapped'),
  kase('canvas-jellyfish', 'day', 'night'),
  kase('canvas-crabs', 'red', 'blue', 'purple', 'olive', 'gold', 'scared', 'party'),
  kase('canvas-seasons', 'newYear', 'valentine', 'stPatrick', 'easter', 'midsummer', 'halloween', 'christmas', 'winter'),
  kase('canvas-monocle', ...['default', 'roundeyes', 'cateyes', 'buttoneyes', 'sleepyeyes', 'cyclops'].flatMap(eyes => [0, 1].map(idx => `${eyes}-${idx}`))),
  kase('canvas-beards', 'beard-thumbnail', 'beard-court', 'beard-large'),
  kase('canvas-santa-beard', 'beard-thumbnail', 'beard-court', 'beard-large'),
  kase('canvas-winter', 'santa', 'elf', 'antlers', 'beard-hair', 'snowman', 'snowman-purist', 'white'),
  kase('canvas-patterns', 'reference', ...PATTERN_IDS),
  kase('canvas-gold', ...['Gold', 'Gelb', 'Gold-purist', 'Gelb-purist', ...['tongue', 'fangs', 'whistle', 'sunglasses', 'buttoneyes', 'sleepyeyes'].flatMap(face => [`Gold-face-${face}`, `Gelb-face-${face}`]), ...['headband', 'cap', 'wizard', 'crown'].flatMap(p => [`${p}:gold`, p === 'crown' ? p : `${p}:gelb`])].flatMap(state => [state, `${state}-small`])),
  kase('canvas-faces', 'neutral', 'jump', 'smash', 'lost', 'cheer'),
  kase('canvas-present-ball', ...['mini', 'normal', 'huge'].flatMap(size => [0, 1, 2, 3].map(turn => `${size}-${turn}`))),
  // registry selectors: one state per live member
  kase('registry-colors', ...COLORS), kase('registry-balls', ...BALLS), kase('registry-items', ...ITEMS, 'computed-producers', 'hair-tint:base', ...HAIR_TINTS.map(t => `hair-tint:${t}`)),
  kase('registry-countries', ...COUNTRIES), kase('registry-achievements', ...ACHIEVEMENTS), kase('registry-devices', ...DEVICES),
  kase('wardrobe-sets', 'wardrobe-sets-chip', 'set-card-parts', 'set-part-missing', 'set-complete-mark', 'set-worn'), kase('wardrobe-sets-none', 'wardrobe-sets-absent'),
];
