/** Production quest-screen states; viewport selection covers desktop and mobile layouts. */
export const QUEST_PHASES = ['open', 'in-progress', 'claimable', 'complete-pending', 'credited'] as const;
export const QUEST_PERIODS = ['daily', 'weekly'] as const;
export const QUEST_SIZES = ['mobile'] as const;
export const QUEST_MATRIX = QUEST_PERIODS.flatMap(period => QUEST_PHASES.flatMap(phase => QUEST_SIZES.map(size => ({ period, phase, size, id: `quests-${period}-${phase}-${size}` }))));
export const QUEST_EXTRA_STATES = ['loading', 'error-retry', 'unsupported', 'no-profile', 'reset-archived', 'purist', 'custom-long', 'participants', 'goal-updated', 'normal-names', 'countdown-daily', 'countdown-daily-red', 'countdown-weekly', 'countdown-weekly-red', 'claim-offline', 'event-open', 'event-claimable', 'event-credited', 'event-ended', 'bonus-open', 'bonus-claimable', 'bonus-pending', 'bonus-credited', 'bonus-offline', 'week-bonus-open', 'week-bonus-claimable', 'week-bonus-pending', 'week-bonus-credited', 'week-bonus-offline'] as const;
export const QUEST_HELP_KINDS = ['standard', 'points', 'bot', 'custom', 'completed', 'event', 'run', 'run-wins', 'run-week', 'run-week-wins'] as const;
