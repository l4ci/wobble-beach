import { icon } from './icon';
import { QUEST_ICONS, registry } from '../../render/icons/quest-registry';
import type { QuestIconName } from '../../render/icons/quest-registry';
export { QUEST_ICONS } from '../../render/icons/quest-registry';
export type { QuestIconName } from '../../render/icons/quest-registry';
import type { QuestInstance } from '../../config/quests';
import { questDefinition } from '../../profile/quest-catalogue';

/** The one place that maps a quest type to its icon: by goal unit, with the fallback for anything unknown. */
export function questIconName(typeId: QuestInstance['typeId']): QuestIconName {
  const metric = questDefinition(typeId)?.metric;
  return metric && metric in QUEST_ICONS ? metric : 'fallback';
}

/** Decorative icon from its name; hidden from screen readers. A 22 px drawing in the 24 px box of the quest line. */
export function renderQuestIcon(name: QuestIconName): string {
  return `<span class="quest-ico" data-quest-icon="${name}" aria-hidden="true">${icon(`quest:${name}`, registry, { inheritStyle: true })}</span>`;
}

/** Decorative icon beside the quest name for a quest type. */
export function questIcon(typeId: QuestInstance['typeId']): string {
  return renderQuestIcon(questIconName(typeId));
}

/** Gold coin before the reward amount. */
export const QUEST_COIN = icon('quest:coin', registry, { inheritStyle: true });

/** Check mark of a credited quest; the status is also text for screen readers. */
export const QUEST_CHECK = icon('quest:check', registry, { inheritStyle: true });

/** Saving proposals share the check's slot. The clock is the current default until the library pick. */
export type QuestSavingMark = 'clock' | 'hourglass' | 'dots';
export function questSavingMark(mark: QuestSavingMark = 'clock'): string {
  return icon(`quest:saving-${mark}`, registry, { inheritStyle: true });
}
