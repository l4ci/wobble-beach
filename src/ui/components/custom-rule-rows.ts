import { ruleChoice, ruleTitleKey, type RuleName } from './rule-names';
import { CUSTOM_DEFAULT, type CustomRules } from '../../config/rules';
import { t } from '../../i18n';

export interface RuleRow { readonly label: string; readonly value: string; readonly icon?: RuleName['icon'] }

/** The rows after points and lead, in the order of the pause screen. */
const ROWS = ['gravity', 'ball', 'touches', 'net', 'bounce', 'blob', 'golden', 'time', 'catchup', 'speedup', 'jump', 'arena', 'daytime'] as const;

/** Custom rules that differ from `CUSTOM_DEFAULT`, worded like the match setup chips. Speed and sets are shown elsewhere. */
export function changedRuleRows(r: CustomRules): RuleRow[] {
  const d = CUSTOM_DEFAULT, rows: RuleRow[] = [];
  const row = <K extends 'points' | 'deuce' | typeof ROWS[number]>(field: K): RuleRow => {
    const { label, icon } = ruleChoice(field, r[field]);
    return { label: t(ruleTitleKey(field)), value: label, ...(icon ? { icon } : {}) };
  };
  if (r.golden) rows.push({ label: t('menu.setup.points'), value: t('menu.setup.notUsed') }, { label: t('menu.setup.lead'), value: t('menu.setup.notUsed') });
  else {
    if (r.points !== d.points) rows.push(row('points'));
    if (r.deuce !== d.deuce) rows.push(row('deuce'));
  }
  for (const field of ROWS) if (r[field] !== d[field]) rows.push(row(field));
  return rows;
}
