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
  touches: '<path d="M8 21v-9L6 9.5a1.6 1.6 0 0 1 2.600-1.800L10 10V4.500a1.500 1.500 0 0 1 3 0V10l.500-1.500a1.500 1.500 0 0 1 3 .5L17 11l.5-1.200a1.500 1.500 0 0 1 2.800.7V15c0 3.500-2 6-5.500 6z" class="qi-white"/>',
  wins: '<path d="M7 4h10v5a5 5 0 0 1-10 0z" class="qi-sun"/><path d="M7 6H4v1.500A3 3 0 0 0 7 10.500M17 6h3v1.500a3 3 0 0 1-3 3"/><path d="M12 14v4M8 21h8M9.500 18h5"/>',
  sets: '<rect x="3" y="4" width="18" height="4.500" rx="1.500" class="qi-sun"/><rect x="3" y="10" width="18" height="4.500" rx="1.500" class="qi-white"/><rect x="3" y="16" width="18" height="4.500" rx="1.500" class="qi-white"/>',
  smashes: '<path d="M13.500 2L5 13.500h6L10 22l9-12h-6z" class="qi-sun"/>',
  dates: '<rect x="3.500" y="5" width="17" height="15.500" rx="2.500" class="qi-white"/><path d="M3.500 10h17M8 3v4M16 3v4"/><path d="M8 14.500h2M14 14.500h2M8 17.500h2" />',
  colors: '<path d="M12 3.500C7 3.500 3 7 3 11.500c0 3 2.500 4 4.500 4h1.800c1.200 0 1.700 1 1.200 2-.600 1.300.200 3 2 3C18 20.500 21 16.500 21 12 21 7 17 3.500 12 3.500z" class="qi-white"/><circle cx="8" cy="10.500" r="1.300" class="qi-red"/><circle cx="12" cy="7.800" r="1.300" class="qi-sun"/><circle cx="16.200" cy="10.800" r="1.300" class="qi-ink"/>',
  levels: '<path d="M3 20h5v-5h5v-5h5" /><path d="M14.500 7L18 3.500 21.500 7"/><path d="M18 3.500V10"/>',
  fallback: '<path d="M12 3l2.700 5.600 6.100.8-4.500 4.200 1.100 6-5.400-3-5.400 3 1.100-6L3.200 9.400l6.100-.8z" class="qi-sun"/>',
};

/** The one place that maps a quest type to its icon: by goal unit, with the fallback for anything unknown. */
export function questIconName(typeId: QuestInstance['typeId']): QuestIconName {
  const metric = questDefinition(typeId)?.metric;
  return metric && metric in QUEST_ICONS ? metric : 'fallback';
}

/** Decorative icon beside the quest name; hidden from screen readers. */
export function questIcon(typeId: QuestInstance['typeId']): string {
  const name = questIconName(typeId);
  return `<svg class="quest-ico" data-quest-icon="${name}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${QUEST_ICONS[name]}</svg>`;
}
