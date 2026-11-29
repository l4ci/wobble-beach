import { QUEST_HELP_KINDS, QUEST_ICON_NAMES } from '../obligations.ts';
import { caseDeclaration, kase } from '../case-declaration.ts';

/** Stable group position in the catalog; new groups can append without editing a registry. */
export const order = 1;
export const caseDecls = [
  ...QUEST_HELP_KINDS.map(kind => kase(`quests-help-${kind}`, 'closed', 'open')),
  ...['badge', 'claims', 'all-done', 'pending', 'no-profile', 'unknown', 'purist', 'long-name', 'nudge'].map(state => kase(`quests-home-${state}`, state)),
  kase('quests-icons', ...QUEST_ICON_NAMES),
  kase('quests-saving-marks', 'clock', 'hourglass', 'dots'),
  kase('quests-home', 'entry'),
  kase('home-menu-badges', 'quests-gold', 'quests-red', 'quests-check', 'quests-saving', 'achievements-gold'),
  kase('quests-pause', 'entry', 'open', 'period-tabs', 'corner-close', 'closed'),
  ...['daily', 'weekly'].flatMap(period => ['open', 'in-progress', 'claimable', 'complete-pending', 'credited'].flatMap(phase => ['desktop', 'mobile'].map(size => kase(`quests-${period}-${phase}-${size}`, phase)))),
  ...['loading', 'error-retry', 'unsupported', 'no-profile', 'reset-archived', 'purist', 'custom-long', 'participants', 'goal-updated', 'normal-names', 'countdown-daily', 'countdown-daily-red', 'countdown-weekly', 'countdown-weekly-red', 'claim-offline', 'event-open', 'event-claimable', 'event-credited', 'event-ended'].map(state => kase(`quests-${state}`, state))
];
export const decl = caseDeclaration(caseDecls);
