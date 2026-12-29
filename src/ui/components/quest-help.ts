import type { WeeklyEventNameKey } from '@wobble/shared/protocol';
import type { QuestInstance } from '../../config/quests';
import type { ColorName } from '../../data/colors';
import type { GameMode } from '../../config/rules';
import { colorLabel } from '../../data/colors';
import { baseItemId } from '../../data/items';
import { botDifficultyName } from '../../profile/bot-label';
import { questModeRules } from '../../profile/quest-modes';
import { questDefinition } from '../../profile/quest-catalogue';
import { t, type TextKey } from '../../i18n';
import { questHelpKey, questModifier, questModifierKey } from '../text-keys';
import { esc } from '../dom';
import { itemLabel } from '../item-label';
import { modeIcon, modeIconCrossed } from './mode-icons';

/** Name of what the quest asks for (colour, item, ball, bot level or the weekly event); empty for quests without such a parameter. */
export function questParamName(q: QuestInstance): string {
  const p = q.params;
  if (q.typeId === 'W15' && p.eventId) return t(`event.name.${p.eventId}` as WeeklyEventNameKey);
  // A wear quest counts any colour of its item (#2490), so it names the base item, also for a target saved as a colour.
  return p.color ? colorLabel(p.color as ColorName) : p.item ? itemLabel(baseItemId(p.item)) :p.ball ? itemLabel(p.ball) : p.botLevel !== undefined ? botDifficultyName(p.botLevel) : '';
}

const MODE_NAME: Record<GameMode, TextKey> = {
  bot: 'menu.mode.bot', '2p': 'menu.mode.2p', tournament: 'menu.mode.tour', online: 'menu.mode.online', bots: 'menu.mode.bots',
};
const modifierText = (q: QuestInstance): string => t(questModifierKey(questModifier(q.params)));

/** What to do, in the player's words. */
export function questHelpWhat(q: QuestInstance): string {
  const custom = questDefinition(q.typeId)?.restriction === 'custom';
  return t(questHelpKey(q.typeId), { n: q.target, name: questParamName(q), modifier: custom ? modifierText(q) : '' });
}

/** Panel content of a quest's help button: the task, then where it does not count, then what Custom rules and a Bonus Run do. Escaped markup. */
export function questHelpHtml(q: QuestInstance): string {
  const rules = questModeRules(q);
  const crossed = rules.crossed.map(mode => `<li data-mode="${mode}">${modeIconCrossed(mode)}<span>${esc(t(MODE_NAME[mode]))}</span></li>`);
  if (rules.custom === 'crossed') crossed.push(`<li data-mode="custom">${modeIconCrossed('custom')}<span>${esc(t('quests.help.customName'))}</span></li>`);
  if (rules.run === 'crossed') crossed.push(`<li data-mode="run">${modeIconCrossed('run')}<span>${esc(t('menu.mode.run'))}</span></li>`);
  const run = rules.run === 'one-match' ? t('quests.help.runMatch') : rules.run === 'one-win' ? t('quests.help.runWin') : '';
  const condition = rules.custom === 'min-points' ? t('quests.help.customMin')
    : rules.custom === 'mild' ? t('quests.help.customMild')
    : rules.custom === 'any' ? t('quests.help.customAny')
    : rules.custom === 'required' ? t('quests.help.customReq', { modifier: modifierText(q) }) : '';
  return `<p class="hp-what">${esc(questHelpWhat(q))}</p>${crossed.length ? `<p class="hp-h">${esc(t('quests.help.crossed'))}</p><ul class="hp-list">${crossed.join('')}</ul>` : ''}${condition ? `<p class="hp-cust">${modeIcon('custom')}<span>${esc(condition)}</span></p>` : ''}${run ? `<p class="hp-run">${modeIcon('run')}<span>${esc(run)}</span></p>` : ''}`;
}
