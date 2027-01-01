import type { RuleInputs } from '../../config/rules';
import { t } from '../../i18n';
import { matchLengthLabel } from './rule-icons';
import { customRulePills } from './rule-pills';

// Apart from `rule-pills.ts`: only the late match and tournament setups read this line, so it stays out of the first load.
/**
 * The rules that apply now in one line, for a folded rules block (#3257): length and speed, or for Custom its length, its points
 * and every rule that differs from Standard.
 */
export function rulesLine(r: Pick<RuleInputs, 'turbo' | 'setsMode' | 'custom'>): string {
  const c = r.custom;
  if (!c.on) return [matchLengthLabel(r.setsMode), t(r.turbo ? 'menu.setup.speedTurbo' : 'menu.setup.speedNormal')].join(' · ');
  // A golden point has no target score; it is named among the changes.
  const base = [matchLengthLabel(c.sets), ...(c.golden ? [] : [t('menu.setup.to', { n: c.points })])];
  const changed = customRulePills(c).filter(p => p.changed && !base.includes(p.label)).map(p => p.label);
  return [t('menu.setup.custom'), ...base, ...changed].join(' · ');
}
