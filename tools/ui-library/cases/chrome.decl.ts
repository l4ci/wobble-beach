import { caseDeclaration, kase } from '../case-declaration.ts';
import { C, U, at, same } from '../obligations.ts';
import type { Obligation } from '../types.ts';

/** Stable group position in the catalog; new groups can append without editing a registry. */
export const order = 17;
export const caseDecls = [
  kase('pause-overview', 'bot', '2p', 'bots', 'online', 'untrusted-color', 'custom-rules', 'bo1', 'bo3', 'bo5', 'other-sets', 'pad-missing', 'pad-back', 'pad-unsure', 'pad-both-lost', 'pad-none'),
  kase('pause-actions', 'give-up', 'leave', 'end-game', 'resume', 'close', 'settings', 'stats'),
  kase('pause-give-up', 'confirm', 'cancelled', 'closed-x'),
  kase('pause-who', 'question', 'names', 'back', 'closed'),
  kase('pause-online', 'online-leave', 'online-give-up', 'online-link-down'),
  kase('tournament-running', 'title', 'pending', 'next', 'done', 'winner-loser', 'last-result', 'eliminated', 'abort', 'start', 'pad-focus', 'standard-rules', 'custom-rules'),
  kase('tournament-conflict', 'input-conflict', 'start-disabled'),
  kase('tournament-finished', 'finished', 'podium', 'stats-box', 'again', 'to-menu'),
  kase('tournament-podium', 'three-places', 'two-places', 'unbroken-names', 'purist'),
  kase('tournament-abort-confirm', 'ask', 'countdown', 'back', 'start-hidden'),
  kase('tournament-double', 'losers-bracket', 'grand-final', 'winner-line', 'open-line', 'open-places'),
  kase('tilt-hud', 'permission-visible', 'hidden', 'granted-hidden'),
  kase('rotate-hint', 'shown', 'hidden', 'closed'),
  kase('game-over-buttons', 'bot', '2p', 'tournament', 'given-up-bot', 'given-up-2p', 'given-up-tournament', 'keyboard-open', 'pointer-open', 'loser-wins', 'one-set', 'hidden-bots', 'hidden-online', 'hidden-running', 'facts-open'),
  kase('game-over-awards', 'one-award', 'two-awards', 'streak', 'level-up', 'level-gold', 'milestone', 'first-win', 'notice', 'progression-off', 'no-awards'),
  kase('game-over-figures', 'clear-win', 'close-win', 'loss', 'long-names', 'no-winner', 'purist'),
  kase('menu-button', 'menu', 'in-match', 'close', 'hidden'),
  kase('touch-sticks', 'sticks', 'jump-button', 'cross'),
  kase('reaction-picker-touch', 'closed', 'open', 'locked'),
  kase('match-hints', 'pictures', 'turn-phone', 'help-line'),
  kase('control-hint', 'keyboard', 'gamepad', 'tilt', 'stick-jump', 'fixed-layout', 'first-match', 'two-players', 'two-mixed', 'team-pair', 'team-four', 'off'),
  kase('navigation-leave', 'open', 'stay', 'leave', 'closed'),
  kase('menu-brand', 'home', 'behind-card', 'hidden'),
  kase('boot-error', 'alert'),
  kase('board-hosts', 'narrow', 'default', 'wide', 'title-text')
];
export const decl = caseDeclaration(caseDecls);

const P = `${U}pause.ts`;
const O = `${U}tournament-overlay.ts`;
const G = `${U}game-over.ts`;
const nav = `${C}navigation-leave.ts`;
/** Source occurrence -> family -> required states -> cases of this group (#1985: one home per group). */
export const obligations: readonly Obligation[] = [
  ...([['control-hint', 'control-hint', 'keyboard'], ['game-over', 'game-over-awards', 'one-award'], ['pause', 'pause-overview', 'bot'], ['tilt-hud', 'tilt-hud', 'permission-visible'], ['touch-sticks', 'touch-sticks', 'sticks'], ['tournament-overlay', 'tournament-running', 'title']] as const).map(([file, kase, state]) => at(`${U}${file}.ts`, 'ui-module', 'screen module', [state], [kase])),
  ...([['award-presenter', 'game-over-awards', 'one-award'], ['custom-rule-rows', 'pause-overview', 'custom-rules'], ['rule-icons', 'pause-overview', 'custom-rules'], ['logo', 'menu-brand', 'home'], ['menu-brand', 'menu-brand', 'home'], ['navigation-leave', 'navigation-leave', 'open']] as const).map(([file, kase, state]) => at(`${C}${file}.ts`, 'ui-module', 'component module', [state], [kase])),
  at(`${C}reaction-wheel.ts`, 'ui-module', 'component module', ['open'], ['reaction-picker-touch']),
  at(`${C}reaction-grid-place.ts`, 'ui-module', 'component module', ['open'], ['reaction-picker-touch']),
  // One tagline is drawn at random per visit; each is a text variant of the brand's home state.
  ...['lan', 'free', 'again', 'gg', 'set', 'ball', 'wind', 'lag', 'controller', 'skill', 'sport', 'grass', 'sunscreen', 'sand', 'boss', 'abs']
    .map(k => at(`${U}main-menu.ts`, `registry:MAIN_TAGLINES.menu.main.tagline.${k}`, 'home tagline', ['home'], ['menu-brand'])),
  at(`${U}touch-sticks.ts`, 'control:button#react-btn', 'touch reaction opener', ['closed', 'open'], ['reaction-picker-touch']),
  at(`${C}reaction-wheel.ts`, 'control:create:button@mountReactionWheel', 'reaction slot', ['open', 'locked'], ['reaction-picker-touch']),
  at(`${C}board.ts`, 'ui-module', 'board on the game overlay host', ['narrow', 'default', 'wide', 'title-text'], ['board-hosts']),
  ...same(`${C}board.ts`, 'BoardOptions.size', ['narrow', 'wide'], 'board size', 'board-hosts'),
  at(`${C}result-figures.ts`, 'ui-module', 'result board figures', ['clear-win', 'loss', 'no-winner', 'purist'], ['game-over-figures']),
  ...([['winner', 'clear-win'], ['loser', 'loss'], ['even', 'no-winner']] as const).map(([place, state]) => at(`${C}result-figures.ts`, `state:FigurePlace.${place}`, 'result figure place', [state], ['game-over-figures'])),
  at(`${C}result-board.ts`, 'ui-module', 'result board body', ['clear-win', 'no-winner', 'purist'], ['game-over-figures']),
  at(`${C}result-board.ts`, 'control:button~screens.go.facts', 'match facts fold', ['bot', 'facts-open'], ['game-over-buttons']),
  at(P, 'screen:m-pause', 'pause screen', ['bot', '2p', 'bots', 'online', 'custom-rules', 'bo1', 'bo3', 'bo5', 'other-sets', 'pad-missing', 'pad-back', 'pad-unsure', 'pad-both-lost', 'pad-none'], ['pause-overview']),
  at(P, 'control:button#p-resume', 'primary button', ['resume'], ['pause-actions']),
  at(P, 'control:button#p-settings', 'button', ['settings'], ['pause-actions']),
  at(P, 'control:button#p-stats', 'button', ['stats'], ['pause-actions']),
  at(P, 'control:button#p-who-0', 'player button', ['names'], ['pause-who']),
  at(P, 'control:button#p-who-1', 'player button', ['names'], ['pause-who']),
  at(P, 'control:button#p-who-back', 'back button', ['back'], ['pause-who']),
  at(P, 'control:button#p-main', 'leave button', ['give-up', 'leave', 'end-game', 'online-leave', 'online-give-up', 'online-link-down'], ['pause-actions', 'pause-online']),
  at('src/ui/screens/defs.ts', 'screen:tour', 'tournament overlay', ['title', 'pending', 'next', 'done', 'winner-loser', 'last-result', 'eliminated', 'input-conflict', 'finished', 'podium', 'stats-box', 'losers-bracket', 'grand-final'],
    ['tournament-running', 'tournament-conflict', 'tournament-finished', 'tournament-double']),
  at(`${C}podium.ts`, 'ui-module', 'tournament podium', ['three-places', 'two-places', 'unbroken-names', 'purist'], ['tournament-podium']),
  at(O, 'control:button#t-abort', 'back button', ['abort', 'to-menu'], ['tournament-running', 'tournament-finished']),
  at(O, 'control:button#t-abort-cancel', 'button', ['back'], ['tournament-abort-confirm']),
  at(O, 'control:button#t-abort-go', 'danger button', ['countdown'], ['tournament-abort-confirm']),
  at(O, 'control:button#t-go', 'primary button', ['start', 'start-disabled', 'again'], ['tournament-running', 'tournament-conflict', 'tournament-finished']),
  at(`${C}rotate-hint.ts`, 'ui-module', 'component module', ['shown', 'hidden', 'closed'], ['rotate-hint']),
  at(`${U}tilt-hud.ts`, 'control:button#tiltperm', 'permission prompt', ['permission-visible', 'hidden', 'granted-hidden'], ['tilt-hud']),
  at(G, 'control:create:button@render', 'game over button', ['bot', '2p', 'tournament'], ['game-over-buttons']),
  at('src/app/boot-error.ts', 'control:create:button@reportBootFailure', 'reload button', ['alert'], ['boot-error']),
  at('index.html', 'control:button#menubtn', 'menu button', ['menu', 'in-match', 'close', 'hidden'], ['menu-button']),
  at(nav, 'control:button#navigation-stay', 'primary button', ['open', 'stay'], ['navigation-leave']),
  at(nav, 'control:button#navigation-confirm-leave', 'button', ['open', 'leave'], ['navigation-leave']),
];
