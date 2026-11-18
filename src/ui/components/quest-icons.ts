import type { QuestInstance } from '../../config/quests';
import type { QuestDefinition } from '../../profile/quest-catalogue';
import { questDefinition } from '../../profile/quest-catalogue';

/** Quest icon names: one per goal unit of the quest catalogue, plus the fallback for a unit without a drawing. */
export type QuestIconName = QuestDefinition['metric'] | 'fallback';

/**
 * Inner SVG of each icon, drawn on a 24 x 24 grid with a 2 px round ink stroke. Fills use the classes
 * qi-white, qi-sun and qi-red (quests.css) so the drawings follow the colour tokens.
 */
export const QUEST_ICONS: Readonly<Record<QuestIconName, string>> = {
  matches: '<path d="M5 21V4"/><path d="M5 5h13l-3.5 4 3.5 4H5z" class="qi-red"/>',
  points: '<circle cx="12" cy="12" r="9" class="qi-white"/><path d="M3.5 10Q12 4 20.5 10M5 17Q12 11 19 17"/>',
  touches: '<path d="M8 21v-9L6 9.5a1.6 1.6 0 0 1 2.6-1.8L10 10V4.5a1.5 1.5 0 0 1 3 0V10l.5-1.5a1.5 1.5 0 0 1 3 .5L17 11l.5-1.2a1.5 1.5 0 0 1 2.8.7V15c0 3.5-2 6-5.5 6z" class="qi-white"/>',
  wins: '<path d="M7 4h10v5a5 5 0 0 1-10 0z" class="qi-sun"/><path d="M7 6H4v1.5A3 3 0 0 0 7 10.5M17 6h3v1.5a3 3 0 0 1-3 3"/><path d="M12 14v4M8 21h8M9.5 18h5"/>',
  sets: '<rect x="3" y="4" width="18" height="4.5" rx="1.5" class="qi-sun"/><rect x="3" y="10" width="18" height="4.5" rx="1.5" class="qi-white"/><rect x="3" y="16" width="18" height="4.5" rx="1.5" class="qi-white"/>',
  smashes: '<path d="M13.5 2L5 13.5h6L10 22l9-12h-6z" class="qi-sun"/>',
  dates: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5" class="qi-white"/><path d="M3.5 10h17M8 3v4M16 3v4"/><path d="M8 14.5h2M14 14.5h2M8 17.5h2" />',
  colors: '<path d="M12 3.5C7 3.5 3 7 3 11.5c0 3 2.5 4 4.5 4h1.8c1.2 0 1.7 1 1.2 2-.6 1.3.2 3 2 3C18 20.5 21 16.5 21 12 21 7 17 3.5 12 3.5z" class="qi-white"/><circle cx="8" cy="10.5" r="1.3" class="qi-red"/><circle cx="12" cy="7.8" r="1.3" class="qi-sun"/><circle cx="16.2" cy="10.8" r="1.3" class="qi-ink"/>',
  levels: '<path d="M3 20h5v-5h5v-5h5" /><path d="M14.5 7L18 3.5 21.5 7"/><path d="M18 3.5V10"/>',
  fallback: '<path d="M12 3l2.7 5.6 6.1.8-4.5 4.2 1.1 6-5.4-3-5.4 3 1.1-6L3.2 9.4l6.1-.8z" class="qi-sun"/>',
};

/** The one place that maps a quest type to its icon: by goal unit, with the fallback for anything unknown. */
export function questIconName(typeId: QuestInstance['typeId']): QuestIconName {
  const metric = questDefinition(typeId)?.metric;
  return metric && metric in QUEST_ICONS ? metric : 'fallback';
}

/** Decorative icon from its name; hidden from screen readers. A 22 px drawing in the 24 px box of the quest line. */
export function renderQuestIcon(name: QuestIconName): string {
  return `<span class="quest-ico" data-quest-icon="${name}" aria-hidden="true"><svg viewBox="0 0 24 24" focusable="false">${QUEST_ICONS[name]}</svg></span>`;
}

/** Decorative icon beside the quest name for a quest type. */
export function questIcon(typeId: QuestInstance['typeId']): string {
  return renderQuestIcon(questIconName(typeId));
}

/** Gold coin before the reward amount. */
export const QUEST_COIN = '<svg class="quest-coin" viewBox="0 0 32 32" aria-hidden="true" focusable="false"><circle cx="16" cy="16" r="13" fill="#ffc83d" stroke="#1d2340" stroke-width="3"/><circle cx="16" cy="16" r="7.5" fill="none" stroke="#d9a400" stroke-width="2.5"/><path d="M9 9a10 10 0 0 1 9-3" fill="none" stroke="#fff3b0" stroke-width="2.5" stroke-linecap="round"/></svg>';

/** Check mark of a credited quest; the status is also text for screen readers. */
export const QUEST_CHECK = '<svg class="quest-check" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M3 8.5l3.2 3L13 4.5"/></svg>';

/** Saving proposals share the check's slot. The clock is the current default until the library pick. */
export type QuestSavingMark = 'clock' | 'hourglass' | 'dots';
export function questSavingMark(mark: QuestSavingMark = 'clock'): string {
  const paths = {
    clock: '<circle cx="8" cy="8" r="6"/><path d="M8 4v4l2.5 1.5"/>',
    hourglass: '<path d="M4 2h8M4 14h8M5 2v3l6 6v3M11 2v3l-6 6v3"/>',
    dots: '<circle cx="3" cy="8" r="1"/><circle cx="8" cy="8" r="1"/><circle cx="13" cy="8" r="1"/>',
  };
  return `<svg class="quest-saving" data-saving-mark="${mark}" viewBox="0 0 16 16" aria-hidden="true" focusable="false">${paths[mark]}</svg>`;
}
