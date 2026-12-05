/** The explicit AC-8 cross product; the browser fixture and Node mirror share these names. */
export const QUEST_PHASES = ['open', 'in-progress', 'claimable', 'complete-pending', 'credited'] as const;
export const QUEST_PERIODS = ['daily', 'weekly'] as const;
export const QUEST_SIZES = ['desktop', 'mobile'] as const;
export const QUEST_MATRIX = QUEST_PERIODS.flatMap(period => QUEST_PHASES.flatMap(phase => QUEST_SIZES.map(size => ({ period, phase, size, id: `quests-${period}-${phase}-${size}` }))));
export const QUEST_EXTRA_STATES = ['loading', 'error-retry', 'unsupported', 'no-profile', 'reset-archived', 'purist', 'custom-long', 'participants', 'goal-updated', 'normal-names', 'countdown-daily', 'countdown-daily-red', 'countdown-weekly', 'countdown-weekly-red', 'claim-offline', 'event-open', 'event-claimable', 'event-credited', 'event-ended'] as const;
export const QUEST_HELP_KINDS = ['standard', 'turbo', 'bot', 'custom', 'completed', 'event'] as const;
