import { QUEST_HELP_KINDS, QUEST_ICON_NAMES, C, U, at, members, tip } from '../obligations.ts';
import type { Obligation } from '../types.ts';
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

const QUEST_HELP_CASES = QUEST_HELP_KINDS.map(kind => `quests-help-${kind}`);
/** Source occurrence -> family -> required states -> cases of this group (#1985: one home per group). */
export const obligations: readonly Obligation[] = [
  ...QUEST_ICON_NAMES.map(name => at('src/render/icons/quest-registry.ts', `state:QuestIconName.${name}`, 'quest drawing identity', [name], ['quests-icons'])),
  at('src/render/icons/registry.ts', 'state:DrawnIcon.paint.quest', 'standalone quest paint', [...QUEST_ICON_NAMES], ['quests-icons']),
  at('src/render/icons/registry.ts', 'state:DrawnIcon.paint.quest-check', 'credited quest mark paint', ['credited'], ['quests-daily-credited-desktop']),
  at('src/render/icons/registry.ts', 'state:DrawnIcon.paint.quest-saving', 'saving quest mark paint', ['clock', 'hourglass', 'dots'], ['quests-saving-marks']),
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
  at('src/ui/screens/defs.ts', 'screen:m-quests-screen', 'quest screen card', ['open'], ['quests-daily-open-mobile', 'quests-pause']),
  at(`${U}quests.ts`, 'state:QuestsFrom.menu', 'quest menu origin', ['open'], ['quests-daily-open-mobile']),
  at(`${U}quests.ts`, 'state:QuestsFrom.pause', 'quest pause origin', ['open', 'closed'], ['quests-pause']),
  at(`${U}quests.ts`, 'control:select#quest-profile', 'quest participant selection', ['participants'], ['quests-participants']),
  at(tip, 'control:create:button@mountRichHelpTip', 'quest help button', ['closed', 'open'], [...QUEST_HELP_CASES]),
  at(`${C}quest-help.ts`, 'ui-module', 'quest help panel content', ['closed', 'open'], [...QUEST_HELP_CASES]),
  at(`${U}main-menu.ts`, 'screen:m-step1', 'home badge colours (#1680)', ['quests-gold', 'quests-red', 'quests-check', 'quests-saving', 'achievements-gold'], ['home-menu-badges']),
];
