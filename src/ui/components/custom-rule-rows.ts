import { ruleLabel } from './rule-icons';
import type { ChipOption } from './chips';
import { CUSTOM_CHOICES as CC, CUSTOM_DEFAULT, type CustomRules } from '../../config/rules';
import { DEUCE_MARGIN, TOUCHES_UNLIMITED } from '../../config/constants';
import { t, textKey } from '../../i18n';
import type { TextKey } from '../../i18n';

export interface RuleRow { readonly label: string; readonly value: string; readonly icon?: ChipOption<unknown>['icon'] }

/** Index of `v` among the setup's choices, so labels follow the chip order of `match-setup`. */
const idx = (choices: readonly (number | boolean)[], v: number | boolean) => choices.indexOf(v);

/** Label of the speed chip for a custom speed (the factor must be one of `CUSTOM_CHOICES.speed`). */
export function customSpeedKey(speed: number): TextKey | null {
  const i = idx(CC.speed, speed);
  return i < 0 ? null : textKey(`menu.setup.speed.${i}`);
}
export function customSpeedLabel(speed: number): string | null {
  const key = customSpeedKey(speed);
  return key ? t(key) : null;
}

/** Custom rules that differ from `CUSTOM_DEFAULT`, worded like the match setup chips. Speed and sets are shown elsewhere. */
export function changedRuleRows(r: CustomRules): RuleRow[] {
  const d = CUSTOM_DEFAULT, rows: RuleRow[] = [];
  if (r.points !== d.points) rows.push({ label: t('menu.setup.points'), value: t('menu.setup.to', { n: r.points }) });
  if (r.deuce !== d.deuce) rows.push({ label: t('menu.setup.lead'), value: r.deuce ? t('menu.setup.lead.margin', { n: DEUCE_MARGIN }) : t('menu.setup.lead.any') });
  if (r.gravity !== d.gravity) rows.push({ label: t('menu.setup.gravity'), ...ruleValue(['menu.setup.gravity.normal', 'menu.setup.gravity.moon', 'menu.setup.gravity.jupiter'][idx(CC.gravity, r.gravity)] as TextKey) });
  if (r.ball !== d.ball) rows.push({ label: t('menu.setup.ballSize'), ...ruleValue(['menu.setup.ball.normal', 'menu.setup.ball.huge', 'menu.setup.ball.mini'][idx(CC.ball, r.ball)] as TextKey) });
  if (r.touches !== d.touches) rows.push({ label: t('menu.setup.touches'), value: r.touches === TOUCHES_UNLIMITED ? '∞' : String(r.touches) });
  return rows;
}

function ruleValue(key: TextKey): Pick<RuleRow, 'value' | 'icon'> {
  const { label, icon } = ruleLabel(key);
  return { value: label, icon };
}
