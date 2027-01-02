import { QUEST_HELP_KINDS, QUEST_ICON_NAMES, C, U, at, members } from '../obligations.ts';
import type { Obligation } from '../types.ts';
import { caseDeclaration, kase } from '../case-declaration.ts';

/** Stable group position in the catalog; new groups can append without editing a registry. */
export const order = 1;
export const caseDecls = [
  ...QUEST_HELP_KINDS.map(kind => kase(`quests-help-${kind}`, 'closed', 'open')),
  ...['badge', 'claims', 'done', 'saving', 'no-profile', 'purist', 'long-name', 'nudge'].map(state => kase(`quests-home-${state}`, state)),
  kase('quests-icons', ...QUEST_ICON_NAMES),
  kase('quests-home', 'entry'),
  kase('home-menu-badges', 'goals-coin', 'goals-number', 'goals-check', 'goals-saving'),
  kase('goals-tabs', 'opens-on-gold', 'achievements', 'today'),
  kase('quests-pause', 'entry', 'open', 'period-tabs', 'corner-close', 'closed'),
  ...['daily', 'weekly'].flatMap(period => ['open', 'in-progress', 'claimable', 'complete-pending', 'credited'].flatMap(phase => ['mobile'].map(size => kase(`quests-${period}-${phase}-${size}`, phase)))),
  ...['loading', 'error-retry', 'unsupported', 'no-profile', 'reset-archived', 'purist', 'custom-long', 'participants', 'goal-updated', 'normal-names', 'countdown-daily', 'countdown-daily-red', 'countdown-weekly', 'countdown-weekly-red', 'claim-offline', 'event-open', 'event-claimable', 'event-credited', 'event-ended', 'bonus-open', 'bonus-claimable', 'bonus-pending', 'bonus-credited', 'bonus-offline', 'week-bonus-open', 'week-bonus-claimable', 'week-bonus-pending', 'week-bonus-credited', 'week-bonus-offline'].map(state => kase(`quests-${state}`, state))
];
export const decl = caseDeclaration(caseDecls);

const QUEST_HELP_CASES = QUEST_HELP_KINDS.map(kind => `quests-help-${kind}`);
/** Source occurrence -> family -> required states -> cases of this group (#1985: one home per group). */
export const obligations: readonly Obligation[] = [
  ...QUEST_ICON_NAMES.map(name => at('src/render/icons/quest-registry.ts', `state:QuestIconName.${name}`, 'quest drawing identity', [name], ['quests-icons'])),
  at('src/render/icons/registry.ts', 'state:DrawnIcon.paint.quest', 'standalone quest paint', [...QUEST_ICON_NAMES], ['quests-icons']),
  at('src/render/icons/registry.ts', 'state:DrawnIcon.paint.quest-check', 'credited quest mark paint', ['credited'], ['quests-daily-credited-mobile']),
  at('src/render/icons/registry.ts', 'state:DrawnIcon.paint.quest-saving', 'saving quest mark paint', ['complete-pending'], ['quests-daily-complete-pending-mobile']),
  at(`${U}main-menu.ts`, 'control:button#m-quests', 'quest menu entry', ['entry', 'badge', 'claims', 'done', 'saving', 'no-profile', 'purist', 'long-name', 'nudge', 'goals-coin', 'goals-number', 'goals-check', 'goals-saving'], ['quests-home', 'quests-home-badge', 'quests-home-claims', 'quests-home-done', 'quests-home-saving', 'quests-home-no-profile', 'quests-home-purist', 'quests-home-long-name', 'quests-home-nudge', 'home-menu-badges']),
  at(`${U}pause.ts`, 'control:button#p-quests', 'quest pause entry', ['entry', 'open', 'closed'], ['quests-pause']),
  at(`${C}quests.ts`, 'ui-module', 'quest list', ['open', 'in-progress', 'claimable', 'complete-pending', 'credited', 'claim-offline', 'period-tabs', 'corner-close', 'bonus-open', 'bonus-claimable', 'bonus-pending', 'bonus-credited', 'bonus-offline', 'week-bonus-open', 'week-bonus-claimable', 'week-bonus-pending', 'week-bonus-credited', 'week-bonus-offline'], ['quests-week-bonus-open', 'quests-week-bonus-claimable', 'quests-week-bonus-pending', 'quests-week-bonus-credited', 'quests-week-bonus-offline', 'quests-bonus-open', 'quests-bonus-claimable', 'quests-bonus-pending', 'quests-bonus-credited', 'quests-bonus-offline', 'quests-claim-offline', 'quests-daily-open-mobile', 'quests-daily-in-progress-mobile', 'quests-daily-claimable-mobile', 'quests-daily-complete-pending-mobile', 'quests-daily-credited-mobile', 'quests-pause']),
  at(`${C}quest-icons.ts`, 'ui-module', 'quest icons by goal unit', [...QUEST_ICON_NAMES], ['quests-icons']),
  ...members('src/render/icons/quest-registry.ts', ['registry:QUEST_ICONS.*'], QUEST_ICON_NAMES, 'quest icon drawing', 'quests-icons'),
  // #1408: the quest claim button (the achievement claim look) and the two quest events: ready to claim, claim paid.
  at(`${C}quests.ts`, 'control:button.ach-claim', 'quest claim button', ['claimable', 'claim-offline', 'bonus-claimable', 'bonus-offline', 'week-bonus-claimable', 'week-bonus-offline'], ['quests-week-bonus-claimable', 'quests-week-bonus-offline', 'quests-daily-claimable-mobile', 'quests-claim-offline', 'quests-bonus-claimable', 'quests-bonus-offline']),
  at('src/ui/contracts/quests.ts', 'state:QuestEvent.kind.ready', 'quest gold ready to claim', ['claimable'], ['quests-daily-claimable-mobile']),
  at('src/ui/contracts/quests.ts', 'state:QuestEvent.kind.credit', 'quest claim paid', ['credited'], ['quests-daily-credited-mobile']),
  at(`${C}quests.ts`, 'control:button[data-quest-retry=save]', 'quest save retry', ['error-retry'], ['quests-error-retry']),
  at(`${U}quests.ts`, 'ui-module', 'quest screen card', ['open', 'period-tabs', 'corner-close'], ['quests-daily-open-mobile', 'quests-pause']),
  at('src/ui/screens/defs.ts', 'screen:m-quests-screen', 'quest screen card', ['open'], ['quests-daily-open-mobile', 'quests-pause']),
  at(`${U}quests.ts`, 'state:QuestsFrom.menu', 'quest menu origin', ['open'], ['quests-daily-open-mobile']),
  at(`${U}quests.ts`, 'state:QuestsFrom.pause', 'quest pause origin', ['open', 'closed'], ['quests-pause']),
  at(`${U}quests.ts`, 'control:button#quest-play', 'opens the Play panel, not over a paused match (#3255)', ['today'], ['goals-tabs']),
  at(`${U}quests.ts`, 'control:select#quest-profile', 'quest participant selection', ['participants'], ['quests-participants']),
  at(`${C}quests.ts`, 'control:button.helpbtn', 'help button of a quest row that is a wardrobe link (#3313)', ['normal-names'], ['quests-normal-names']),
  at(`${C}quests.ts`, 'control:button.quest-hit', 'quest row that opens its help', ['closed', 'open'], [...QUEST_HELP_CASES]),
  at(`${C}quest-help.ts`, 'ui-module', 'quest help panel content', ['closed', 'open'], [...QUEST_HELP_CASES]),
  at(`${U}main-menu.ts`, 'screen:m-step1', 'mark on Goals (#3176)', ['goals-coin', 'goals-number', 'goals-check', 'goals-saving'], ['home-menu-badges']),
  ...([['daily', 'today'], ['weekly', 'opens-on-gold'], ['ach', 'achievements']] as const).map(([tab, state]) => at(`${C}goal-claims.ts`, `registry:GOALS_TABS.${tab}`, 'tab of Goals', [state], ['goals-tabs'])),
  at(`${C}goal-claims.ts`, 'ui-module', 'gold to collect per tab', ['opens-on-gold', 'achievements', 'today'], ['goals-tabs']),
];
