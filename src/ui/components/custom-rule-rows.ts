import { ARENAS } from '../../config/arenas';
import { DAYTIMES } from '../../config/sky';
import { ruleLabel } from './rule-icons';
import type { ChipOption } from './chips';
import { CUSTOM_CHOICES as CC, CUSTOM_DEFAULT, type CustomRules } from '../../config/rules';
import { DEUCE_MARGIN, TOUCHES_UNLIMITED } from '../../config/constants';
import { getLang, t } from '../../i18n';
import type { TextKey } from '../../i18n';
import { modifierKeys, setupSpeedKey } from '../text-keys';

export const arenaLabel = (index: number): string => t(`menu.setup.arena.${ARENAS[index] ?? 'random'}`);
export const daytimeLabel = (index: number): string => index > 0 ? t(`menu.setup.daytime.${DAYTIMES[index - 1]}`) : t('menu.setup.arena.random');

export interface RuleRow { readonly label: string; readonly value: string; readonly icon?: ChipOption<unknown>['icon'] }

/** Index of `v` among the setup's choices, so labels follow the chip order of `match-setup`. */
const idx = (choices: readonly (number | boolean)[], v: number | boolean) => choices.indexOf(v);

/** Translation key of the speed chip for a custom speed (the factor must be one of `CUSTOM_CHOICES.speed`). */
export function customSpeedKey(speed: number): TextKey | null {
  const i = idx(CC.speed, speed);
  return i < 0 ? null : setupSpeedKey(i);
}

/** A factor as the setup shows it, with the decimal sign of the language: "1.5×", "1,5×". */
export const factorText = (factor: number): string => `${factor.toLocaleString(getLang())}×`;
/** The words of a speed button: name and factor. */
export const speedName = (speed: number): string => {
  const key = customSpeedKey(speed);
  return key ? `${t(key)}\u00a0(${factorText(speed)})` : factorText(speed);
};
/** One rule as its setup row and choice, for a text outside the setup. */
export const ruleSetting = (label: string, value: string): string => t('menu.setup.ruleValue', { row: label, value });

/** Labels in the order of `CUSTOM_CHOICES.gravity` and `.ball`. */
const GRAVITY_KEYS: readonly TextKey[] = ['menu.setup.gravity.normal', 'menu.setup.gravity.moon', 'menu.setup.gravity.jupiter'];
const BALL_KEYS: readonly TextKey[] = ['menu.setup.ball.normal', 'menu.setup.ball.huge', 'menu.setup.ball.mini'];

/** Custom rules that differ from `CUSTOM_DEFAULT`, worded like the match setup chips. Speed and sets are shown elsewhere. */
export function changedRuleRows(r: CustomRules): RuleRow[] {
  const d = CUSTOM_DEFAULT, rows: RuleRow[] = [];
  if (r.golden) rows.push({ label: t('menu.setup.points'), value: t('menu.setup.notUsed') }, { label: t('menu.setup.lead'), value: t('menu.setup.notUsed') });
  else {
    if (r.points !== d.points) rows.push({ label: t('menu.setup.points'), value: t('menu.setup.to', { n: r.points }) });
    if (r.deuce !== d.deuce) rows.push({ label: t('menu.setup.lead'), value: r.deuce ? t('menu.setup.lead.margin', { n: DEUCE_MARGIN }) : t('menu.setup.lead.any') });
  }
  if (r.gravity !== d.gravity) rows.push({ label: t('menu.setup.gravity'), ...ruleValue(GRAVITY_KEYS[idx(CC.gravity, r.gravity)]) });
  if (r.ball !== d.ball) rows.push({ label: t('menu.setup.ballSize'), ...ruleValue(BALL_KEYS[idx(CC.ball, r.ball)]) });
  if (r.touches !== d.touches) rows.push({ label: t('menu.setup.touches'), value: r.touches === TOUCHES_UNLIMITED ? '∞' : String(r.touches) });
  if (r.net !== d.net) rows.push({ label: t('menu.setup.net'), value: t(modifierKeys('net')[idx(CC.net, r.net)]) });
  if (r.bounce !== d.bounce) rows.push({ label: t('menu.setup.bounce'), value: t(modifierKeys('bounce')[idx(CC.bounce, r.bounce)]) });
  if (r.blob !== d.blob) rows.push({ label: t('menu.setup.wobble'), value: t(modifierKeys('wobble')[idx(CC.blob, r.blob)]) });
  if (r.golden) rows.push({ label: t('menu.setup.golden'), value: t('menu.setup.on') });
  if (r.time) rows.push({ label: t('menu.setup.time'), value: t('menu.setup.time.seconds', { n: r.time }) });
  if (r.catchup) rows.push({ label: t('menu.setup.catchup'), value: t('menu.setup.on') });
  if (r.speedup) rows.push({ label: t('menu.setup.speedup'), value: t('menu.setup.on') });
  if (r.jump !== d.jump) rows.push({ label: t('menu.setup.jump'), value: t(modifierKeys('jump')[idx(CC.jump, r.jump)]) });
  if (r.arena) rows.push({ label: t('menu.setup.arena'), value: arenaLabel(r.arena) });
  if (r.daytime) rows.push({ label: t('menu.setup.daytime'), value: daytimeLabel(r.daytime) });
  return rows;
}

function ruleValue(key: TextKey): Pick<RuleRow, 'value' | 'icon'> {
  const { label, icon } = ruleLabel(key);
  return { value: label, icon };
}
