import type { QuestInstance } from '../../config/quests';
import type { ColorName } from '../../data/colors';
import type { GameMode } from '../../config/rules';
import { colorLabel } from '../../data/colors';
import { botDifficultyName } from '../../profile/bot-label';
import { questModeRules } from '../../profile/quest-modes';
import { questDefinition } from '../../profile/quest-catalogue';
import { t, textKey, type TextKey } from '../../i18n';
import { esc } from '../dom';
import { itemLabel } from '../item-label';
import { modeIcon, modeIconCrossed } from './mode-icons';

/** Name of what the quest asks for (colour, item, ball or bot level); empty for quests without such a parameter. */
export function questParamName(q: QuestInstance): string {
  const p = q.params;
  return p.color ? colorLabel(p.color as ColorName) : p.item ? itemLabel(p.item) : p.ball ? itemLabel(p.ball) : p.botLevel !== undefined ? botDifficultyName(p.botLevel) : '';
}

const MODE_NAME: Record<GameMode, TextKey> = {
  bot: 'menu.mode.bot', '2p': 'menu.mode.2p', tournament: 'menu.mode.tour', online: 'menu.mode.online', bots: 'menu.mode.bots',
};
/** Quests that share one sentence; every other quest has its own `quests.help.<id>`. */
const SHARED: Partial<Record<QuestInstance['typeId'], string>> = {
  D02: 'points', W07: 'points', D03: 'touches', D09: 'wins', W06: 'wins', D10: 'sets', W08: 'sets', D11: 'smashes',
};
const MODIFIER = (q: QuestInstance): string => q.params.rule === 'gravity' ? q.params.value === 1.4 ? 'jupiter' : 'moon' : q.params.rule === 'ball' ? q.params.value === .7 ? 'small' : 'huge' : q.params.rule === 'speed' ? 'speed' : 'touches';

/** What to do, in the player's words. */
export function questHelpWhat(q: QuestInstance): string {
  const custom = questDefinition(q.typeId)?.restriction === 'custom';
  const key = custom ? 'custom' : SHARED[q.typeId] ?? q.typeId;
  return t(textKey(`quests.help.${key}`), { n: q.target, name: questParamName(q), modifier: custom ? t(textKey(`quests.modifier.${MODIFIER(q)}`)) : '' });
}

/** Panel content of a quest's help button: the task, then where it does not count, then what Custom rules do. Escaped markup. */
export function questHelpHtml(q: QuestInstance): string {
  const rules = questModeRules(q);
  const crossed = rules.crossed.map(mode => `<li data-mode="${mode}">${modeIconCrossed(mode)}<span>${esc(t(MODE_NAME[mode]))}</span></li>`);
  if (rules.custom === 'crossed') crossed.push(`<li data-mode="custom">${modeIconCrossed('custom')}<span>${esc(t('quests.help.customName'))}</span></li>`);
  const condition = rules.custom === 'min-points' ? t('quests.help.customMin')
    : rules.custom === 'required' ? t('quests.help.customReq', { modifier: t(textKey(`quests.modifier.${MODIFIER(q)}`)) }) : '';
  return `<p class="hp-what">${esc(questHelpWhat(q))}</p>${crossed.length ? `<p class="hp-h">${esc(t('quests.help.crossed'))}</p><ul class="hp-list">${crossed.join('')}</ul>` : ''}${condition ? `<p class="hp-cust">${modeIcon('custom')}<span>${esc(condition)}</span></p>` : ''}`;
}
