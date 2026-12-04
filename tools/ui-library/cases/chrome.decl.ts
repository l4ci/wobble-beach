import { caseDeclaration, kase } from '../case-declaration.ts';

/** Stable group position in the catalog; new groups can append without editing a registry. */
export const order = 17;
export const caseDecls = [
  kase('pause-overview', 'bot', '2p', 'bots', 'online', 'untrusted-color', 'custom-rules', 'bo1', 'bo3', 'bo5', 'other-sets'),
  kase('pause-actions', 'give-up', 'leave', 'end-game', 'resume', 'close', 'settings', 'stats'),
  kase('pause-online', 'online-leave'),
  kase('tournament-running', 'title', 'pending', 'next', 'done', 'winner-loser', 'last-result', 'eliminated', 'abort', 'start', 'pad-focus', 'standard-rules', 'custom-rules'),
  kase('tournament-conflict', 'input-conflict', 'start-disabled'),
  kase('tournament-finished', 'finished', 'podium', 'stats-box', 'again', 'to-menu'),
  kase('tournament-abort-confirm', 'ask', 'countdown', 'back', 'start-hidden'),
  kase('tournament-double', 'losers-bracket', 'grand-final'),
  kase('tilt-hud', 'permission-visible', 'hidden', 'granted-hidden'),
  kase('game-over-buttons', 'bot', '2p', 'tournament', 'loser-wins', 'hidden-bots', 'hidden-online', 'hidden-running'),
  kase('game-over-awards', 'one-award', 'two-awards', 'streak', 'level-up', 'level-gold', 'milestone', 'progression-off', 'no-awards'),
  kase('menu-button', 'menu', 'in-match', 'close', 'hidden'),
  kase('touch-sticks', 'sticks', 'jump-button'),
  kase('reaction-picker-touch', 'closed', 'open', 'locked'),
  kase('control-hint', 'keyboard', 'gamepad', 'tilt', 'stick-jump', 'fixed-layout', 'off'),
  kase('navigation-leave', 'open', 'stay', 'leave', 'closed'),
  kase('menu-brand', 'home', 'behind-card', 'hidden'),
  kase('boot-error', 'alert'),
  kase('level-ring', 'empty', 'partial', 'large'),
  kase('board-hosts', 'narrow', 'default', 'wide', 'title-text')
];
export const decl = caseDeclaration(caseDecls);
