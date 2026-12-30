import { RUN_BONUSES, RUN_BONUS_IDS, RUN_POINTS, runLevelOf, type RunBonusId, type RunCard } from '../../config/run-bonuses';
import { RUN_CARD_PAY } from '../../data/economy';
import { t } from '../../i18n';
import { esc } from '../dom';
import { bonusMarkSvg } from './bonus-art';

export const bonusName = (id: RunBonusId): string => t(`bonusRun.name.${id}`);
/** Touches a side has without a bonus. */
const TOUCHES = 3;
/** The number in a bonus text, as the player counts it: percent more or less, touches, points. */
export function bonusNumber(id: RunBonusId, level: number): number {
  const value: number = RUN_BONUSES[id].levels[level - 1] ?? 0;
  return id === 'touch' ? TOUCHES + value : id === 'start' ? value : Math.round(Math.abs(value - 1) * 100);
}
export const bonusText = (id: RunBonusId, level: number): string => t(`bonusRun.text.${id}`, { n: bonusNumber(id, level) });
export const groupLabel = (id: RunBonusId): string => `<span class="br-who ${RUN_BONUSES[id].group}">${esc(t(`bonusRun.${RUN_BONUSES[id].group}`))}</span>`;

/** Gold and XP as the player reads them, such as "+5 gold"; a part of 0 is left out. */
export const payHtml = (pay: { readonly gold: number; readonly xp: number }): string =>
  [pay.xp && `<span>${esc(t('screens.go.xp', { n: pay.xp }))}</span>`, pay.gold && `<span class="gold">${esc(t('screens.go.gold', { n: pay.gold }))}</span>`].filter(Boolean).join(' ');
export const cardName = (card: RunCard): string => t(`bonusRun.card.name.${card}`);
export const cardText = (card: RunCard): string => t(`bonusRun.card.text.${card}`, { n: RUN_CARD_PAY[card][card] });

/** The bonuses of a run once each, in the order of the groups. */
export const ownedBonuses = (picks: readonly RunBonusId[]): RunBonusId[] => RUN_BONUS_IDS.filter(id => picks.includes(id));
/** Round marks: the colour says who has the bonus, a small number how often it was taken. */
export function marksHtml(picks: readonly RunBonusId[], fresh?: RunBonusId): string {
  return `<ul class="br-marks">${ownedBonuses(picks).map(id => {
    const n = runLevelOf(picks, id), name = n > 1 ? `${bonusName(id)} ${n}` : bonusName(id);
    return `<li class="br-mark ${RUN_BONUSES[id].group}${id === fresh ? ' fresh' : ''}" title="${esc(name)}">${bonusMarkSvg(id)}<span class="sr-only">${esc(name)}</span>${n > 1 ? `<b aria-hidden="true">${n}</b>` : ''}</li>`;
  }).join('')}</ul>`;
}
const countHtml = (step: number): string => `<span class="br-count">${esc(t('bonusRun.match', { n: step, points: RUN_POINTS }))}</span>`;
/** Beside the court during a match: which match it is and the bonuses that count. */
export const stripHtml = (step: number, picks: readonly RunBonusId[]): string =>
  `${countHtml(step)}${marksHtml(picks, picks.at(-1))}`;
/** On the pause card: which match it is, and every bonus with its name and what it does now. */
export const bonusListHtml = (step: number, picks: readonly RunBonusId[]): string => `${countHtml(step)}<ul>${ownedBonuses(picks).map(id =>
  `<li><span class="br-mark ${RUN_BONUSES[id].group}">${bonusMarkSvg(id)}</span><span><strong>${esc(bonusName(id))}</strong> ${esc(bonusText(id, runLevelOf(picks, id)))}</span></li>`).join('')}</ul>`;
