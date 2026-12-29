import type { RuleInputs } from '../../config/rules';
import { t } from '../../i18n';
import { $ } from '../dom';
import { customRuleRowsHtml, renderCustomRuleControls, ruleStrip, showCustomRules } from './custom-rule-controls';
import { setsChoices } from './rule-icons';
import { cardRow, settingCard } from './setting-card';

/** The two rule sets, and the two speeds of the standard game, for the strips of every setup. */
export const rulesChoices = (): { value: boolean; label: string }[] => [{ value: false, label: t('menu.setup.standard') }, { value: true, label: t('menu.setup.custom') }];
export const speedChoices = (): { value: boolean; label: string }[] => [{ value: false, label: t('menu.setup.speedNormal') }, { value: true, label: t('menu.setup.speedTurbo') }];

/** Card with the Standard/Custom choice and the standard speed and sets, then the shared Custom editor. The screen puts `resetButtonHtml(customPrefix)` into its bottom row. */
export function ruleControlsHtml(prefix: string, customPrefix: string): string {
  const row = (key: string, text: 'menu.setup.rules' | 'menu.setup.speed' | 'menu.setup.sets'): string =>
    cardRow({ id: `r-${prefix}${key}`, text, nameId: `l-${prefix}${key}`, layout: 'wraps', control: `<span id="${prefix}${key}"></span>` });
  return `<div class="rule-set">${settingCard(row('rules', 'menu.setup.rules'), row('speed', 'menu.setup.speed'), row('sets', 'menu.setup.sets'))}<div id="${prefix}custom" hidden>${customRuleRowsHtml(customPrefix)}</div></div>`;
}

/** The caller owns the local draft and rerender callback, including its focus-preserving boundary; `maxSets` bounds the choice of sets. */
export function mountRuleControls(prefix: string, customPrefix: string, rules: Omit<RuleInputs, 'mode'>, onChange: () => void, maxSets: () => number = () => 5): () => void {
  const custom = rules.custom;
  return () => {
    ruleStrip($(prefix + 'rules'), rulesChoices(), custom.on, v => { custom.on = v; onChange(); }, `l-${prefix}rules`);
    ruleStrip($(prefix + 'speed'), speedChoices(), rules.turbo, v => { rules.turbo = v; onChange(); }, `l-${prefix}speed`);
    ruleStrip($(prefix + 'sets'), setsChoices().filter(o => o.value <= maxSets()), rules.setsMode, v => { rules.setsMode = v; onChange(); }, `l-${prefix}sets`);
    $(`r-${prefix}speed`).hidden = $(`r-${prefix}sets`).hidden = custom.on;
    $(prefix + 'custom').hidden = !custom.on;
    showCustomRules(customPrefix, custom.on);
    if (custom.on) renderCustomRuleControls(customPrefix, custom, false, onChange, maxSets());
  };
}
