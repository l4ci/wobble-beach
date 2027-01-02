import type { WeeklyEventNameKey } from '@wobble/shared/protocol';
import type { QuestInstance } from '../../config/quests';
import type { ColorName } from '../../data/colors';
import type { GameMode } from '../../config/rules';
import { colorLabel } from '../../data/colors';
import { baseItemId, colorItemId, itemById } from '../../data/items';
import { botDifficultyName } from '../../profile/bot-label';
import { questModeRules } from '../../profile/quest-modes';
import { customQuestModifier } from '../../profile/quest-catalogue';
import { QUEST_MILD_CUSTOM } from '../../profile/quest-progress';
import { CUSTOM_DEFAULT } from '../../config/rules';
import { changedRuleRows, ruleSetting, speedName } from './custom-rule-rows';
import { t, type TextKey } from '../../i18n';
import { questHelpKey } from '../text-keys';
import { esc } from '../dom';
import { itemLabel, partLabel } from '../item-label';
import { modeIcon, modeIconCrossed } from './mode-icons';

/** Name of what the quest asks for (colour, item, ball, bot level or the weekly event); empty for quests without such a parameter. */
export function questParamName(q: QuestInstance): string {
  const p = q.params;
  if (q.typeId === 'W15' && p.eventId) return t(`event.name.${p.eventId}` as WeeklyEventNameKey);
  // A wear quest counts any colour of its item (#2490), so it names the base item, also for a target saved as a colour.
  return p.color ? colorLabel(p.color as ColorName) : p.item ? itemLabel(baseItemId(p.item)) :p.ball ? itemLabel(p.ball) : p.botLevel !== undefined ? botDifficultyName(p.botLevel) : '';
}

/** The wardrobe's search text and item of a quest to wear something (#3313); null for every other quest. */
export function questWear(q: QuestInstance): { search: string; pick: string } | null {
  const { color, item, ball } = q.params;
  const pick = color ? colorItemId(color as ColorName) : item ? baseItemId(item) : ball;
  if (!pick) return null;
  // The wardrobe finds a tile by its own name, which differs from the item's for a head shape.
  const part = item ? itemById(pick)?.part : undefined;
  return { search: part ? partLabel(part) : questParamName(q), pick };
}

const MODE_NAME: Record<GameMode, TextKey> = {
  bot: 'menu.mode.bot', '2p': 'menu.mode.2p', tournament: 'menu.mode.tour', online: 'menu.mode.online', bots: 'menu.mode.bots',
};
/** The rule a custom mode quest asks for, as the setup names its row and button (#3280). */
export function questModifierText(typeId: string): string {
  const modifier = customQuestModifier(typeId);
  if (!modifier) return '';
  const [rule, value] = modifier;
  if (rule === 'speed') return ruleSetting(t('menu.setup.speed'), speedName(value));
  const row = changedRuleRows({ ...CUSTOM_DEFAULT, [rule]: value })[0]!;
  return ruleSetting(row.label, row.value);
}

/** The changes a mild Custom match may have (`QUEST_MILD_CUSTOM`), by their setup names. */
function mildNames(): Record<'sets' | 'speed' | 'net' | 'catchup' | 'speedup' | 'jump', string> {
  const { speed, net, jump } = QUEST_MILD_CUSTOM;
  const [netRow, jumpRow] = changedRuleRows({ ...CUSTOM_DEFAULT, net: net![0]!, jump: jump![0]! });
  return {
    sets: t('menu.setup.sets'), speed: ruleSetting(t('menu.setup.speed'), speedName(speed![0]!)), net: ruleSetting(netRow!.label, netRow!.value),
    catchup: t('menu.setup.catchup'), speedup: t('menu.setup.speedup'), jump: ruleSetting(jumpRow!.label, jumpRow!.value),
  };
}

/** What to do, in the player's words. */
export function questHelpWhat(q: QuestInstance): string {
  return t(questHelpKey(q.typeId), { n: q.target, name: questParamName(q), modifier: questModifierText(q.typeId) });
}

/** Panel content of a quest's help button: the task, then where it does not count, then what Custom rules and a Bonus Run do. Escaped markup. */
export function questHelpHtml(q: QuestInstance): string {
  const rules = questModeRules(q);
  const crossed = rules.crossed.map(mode => `<li data-mode="${mode}">${modeIconCrossed(mode)}<span>${esc(t(MODE_NAME[mode]))}</span></li>`);
  if (rules.custom === 'crossed') crossed.push(`<li data-mode="custom">${modeIconCrossed('custom')}<span>${esc(t('quests.help.customName'))}</span></li>`);
  if (rules.run === 'crossed') crossed.push(`<li data-mode="run">${modeIconCrossed('run')}<span>${esc(t('menu.mode.run'))}</span></li>`);
  const run = rules.run === 'one-match' ? t('quests.help.runMatch') : rules.run === 'one-win' ? t('quests.help.runWin') : '';
  const condition = rules.custom === 'min-points' ? t('quests.help.customMin')
    : rules.custom === 'mild' ? t('quests.help.customMild', mildNames())
    : rules.custom === 'any' ? t('quests.help.customAny')
    : rules.custom === 'required' ? t('quests.help.customReq', { modifier: questModifierText(q.typeId) }) : '';
  return `<p class="hp-what">${esc(questHelpWhat(q))}</p>${crossed.length ? `<p class="hp-h">${esc(t('quests.help.crossed'))}</p><ul class="hp-list">${crossed.join('')}</ul>` : ''}${condition ? `<p class="hp-cust">${modeIcon('custom')}<span>${esc(condition)}</span></p>` : ''}${run ? `<p class="hp-run">${modeIcon('run')}<span>${esc(run)}</span></p>` : ''}`;
}
