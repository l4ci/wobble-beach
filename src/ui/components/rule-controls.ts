import type { RuleInputs } from '../../config/rules';
import { t } from '../../i18n';
import { $ } from '../dom';
import { chips, renderChipLabel } from './chips';
import { customRuleRowsHtml, renderCustomRuleControls } from './custom-rule-controls';
import { dropdown } from './dropdown';
import { ruleLabel, setsChoices } from './rule-icons';

/** Standard/Custom selector, standard speed/sets and the existing Custom editor; no wrapper changes layout. */
export function ruleControlsHtml(prefix: string, customPrefix: string): string {
  return `<div class="row"><span class="rl" data-i18n="menu.setup.rules"></span><span class="chips" id="${prefix}rules"><button class="chip" type="button"></button><button class="chip" type="button"></button></span></div>
        <div class="row"><span class="rl" data-i18n="menu.setup.speed"></span><span class="chips" id="${prefix}speed"></span></div>
        <div class="row"><span class="rl" data-i18n="menu.setup.sets"></span><span id="${prefix}sets"></span></div>
        <div id="${prefix}custom">${customRuleRowsHtml(customPrefix)}</div>`;
}

/** The caller owns the local draft and rerender callback, including its focus-preserving boundary; `maxSets` bounds the choice of sets. */
export function mountRuleControls(prefix: string, customPrefix: string, rules: Omit<RuleInputs, 'mode'>, onChange: () => void, maxSets: () => number = () => 5): () => void {
  const custom = rules.custom;
  // Keep these controls mounted: rebuilding chips would remove keyboard focus.
  const modeButtons = [...$(prefix + 'rules').querySelectorAll('button')];
  modeButtons.forEach((button, i) => button.addEventListener('click', () => {
    custom.on = i === 1;
    onChange();
  }));

  return () => {
    modeButtons.forEach((button, i) => {
      const selected = custom.on === (i === 1);
      renderChipLabel(button, ruleLabel(i === 1 ? 'menu.setup.custom' : 'menu.setup.standard'));
      button.classList.toggle('on', selected);
      button.setAttribute('aria-pressed', String(selected));
    });
    chips($(prefix + 'speed'), [{ value: false, label: t('menu.setup.speedNormal') }, { value: true, ...ruleLabel('menu.setup.speedTurbo') }], rules.turbo, v => { rules.turbo = v; onChange(); });
    dropdown($(prefix + 'sets'), setsChoices().filter(o => o.value <= maxSets()), rules.setsMode, v => { rules.setsMode = v; onChange(); }, { ariaLabel: t('menu.setup.sets') });
    $(prefix + 'speed').parentElement!.hidden = $(prefix + 'sets').parentElement!.hidden = custom.on;
    const box = $(prefix + 'custom');
    box.hidden = !custom.on;
    if (custom.on) renderCustomRuleControls(customPrefix, custom, false, onChange, maxSets());
  };
}
