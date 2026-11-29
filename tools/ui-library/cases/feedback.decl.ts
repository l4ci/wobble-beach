import { caseDeclaration, kase } from '../case-declaration.ts';

/** Stable group position in the catalog; new groups can append without editing a registry. */
export const order = 9;
export const caseDecls = [
  kase('feedback-toast', 'text-toast', 'achievement-toast', 'reward-toast', 'claimed-toast', 'warning-toast', 'purchase-toast', 'purchase-set-toast', 'quest-toast', 'needs-connection-toast', 'stale-quote-toast', 'out-of-season-toast', 'not-booked-toast', 'three-stacked', 'queue-draining', 'dismissed'),
  kase('feedback-spinner', 'boot-screen', 'in-game-overlay', 'announced-line', 'ball-hidden'),
  kase('feedback-start-wait', 'waiting', 'input-blocked'),
  kase('feedback-confirm', 'idle', 'armed-countdown', 'confirm-ready'),
  kase('feedback-danger-link', 'link', 'box-open', 'final-ready', 'cancelled')
];
export const decl = caseDeclaration(caseDecls);
