import { arenaLabel, daytimeLabel } from './custom-rule-rows';
import { mountHelpTip } from './help-tip';
import { tabRow } from './tab-row';
import { dropdown, type DropdownOption } from './dropdown';
import { arenaPreview, arenaThumb } from './arena-picture';
import { chips, type ChipOption } from './chips';
import { ruleLabel, setsChoices } from './rule-icons';
import { modifierKeys } from '../text-keys';
import { icon } from './icon';
import { registry as marks } from '../../render/icons/mark-registry';
import { CUSTOM_CHOICES as CC, CUSTOM_DEFAULT, type CustomRules } from '../../config/rules';
import { DEUCE_MARGIN } from '../../config/constants';
import { t, type TextKey } from '../../i18n';
import { $, esc } from '../dom';

/**
 * The shared Custom rule controls (#1667): one implementation for solo setup, tournament rules and the online lobby.
 * Each screen places the rows with `customRuleRowsHtml(prefix)` and fills them with `renderCustomRuleControls`; the prefix
 * keeps the ids apart while both screens sit in #cardwrap (solo `cu-`, tournament popup `tcu-`). Row `r-<prefix><key>`,
 * label `l-<prefix><key>`, control host `<prefix><key>`.
 */
const RULE_ROWS: readonly (readonly [key: string, label: TextKey, help: TextKey])[] = [
  ['speed', 'menu.setup.speed', 'menu.setup.help.speed'], ['sets', 'menu.setup.sets', 'menu.setup.help.sets'], ['points', 'menu.setup.points', 'menu.setup.help.points'], ['deuce', 'menu.setup.lead', 'menu.setup.help.deuce'],
  ['arena', 'menu.setup.arena', 'menu.setup.help.arena'], ['daytime', 'menu.setup.daytime', 'menu.setup.help.daytime'],
  ['grav', 'menu.setup.gravity', 'menu.setup.help.grav'], ['ball', 'menu.setup.ballSize', 'menu.setup.help.ball'], ['touch', 'menu.setup.touches', 'menu.setup.help.touch'],
  ['net', 'menu.setup.net', 'menu.setup.help.net'], ['bounce', 'menu.setup.bounce', 'menu.setup.help.bounce'], ['wobble', 'menu.setup.wobble', 'menu.setup.help.wobble'],
  ['golden', 'menu.setup.golden', 'menu.setup.help.golden'], ['time', 'menu.setup.time', 'menu.setup.help.time'], ['catchup', 'menu.setup.catchup', 'menu.setup.help.catchup'],
  ['speedup', 'menu.setup.speedup', 'menu.setup.help.speedup'], ['jump', 'menu.setup.jump', 'menu.setup.help.jump'],
];
/** The two-option rows, drawn as chips; every other row is a dropdown. */
const CHIP_ROWS: readonly string[] = ['deuce', 'golden', 'catchup', 'speedup'];

/** The choices of the time limit (#1695), worded; shared with the online lobby. */
export const timeOptions = (): { value: number; label: string }[] => CC.time.map(n => ({ value: n, label: n ? t('menu.setup.time.seconds', { n }) : t('menu.setup.off') }));
/** The choices of an on/off rule (#1694, #1696), worded. */
export const switchOptions = (): { value: boolean; label: string }[] => [{ value: false, label: t('menu.setup.off') }, { value: true, label: t('menu.setup.on') }];

/** The lock mark a rule label carries where the rules cannot change (the pause, a running bracket). */
export const LOCK_MARK = `<span class="lockmark" aria-hidden="true">${icon('mark:lock', marks)}</span>`;

const labeled = <T extends number | boolean>(values: readonly T[], labels: readonly (string | Pick<ChipOption<unknown>, 'label' | 'icon'>)[]) => {
  if (values.length !== labels.length) throw new Error(`labeled: ${values.length} values, ${labels.length} labels`);
  return values.map((value, i) => {
    const label = labels[i];
    return { value, ...(typeof label === 'string' ? { label } : label) };
  });
};

/** Groups follow the common settings first; keys map to the unchanged persisted CustomRules fields. */
const GROUPS = {
  basic: ['speed', 'sets', 'points', 'deuce', 'touch'],
  environment: ['arena', 'daytime', 'grav', 'ball', 'net', 'bounce', 'wobble', 'jump'],
  special: ['golden', 'time', 'catchup', 'speedup'],
} as const;
type RuleTab = keyof typeof GROUPS;
const FIELDS: Record<string, keyof CustomRules> = { grav: 'gravity', touch: 'touches', wobble: 'blob' };
const activeTabs = new WeakMap<HTMLElement, RuleTab>();

/** Stable rows, tips and tab panels: redraws after a pick retain the selected tab and help-button focus. */
export function customRuleRowsHtml(prefix: string, separator = '\n      '): string {
  const row = (key: string) => `<div class="row cu tipped" id="r-${prefix}${key}"><span class="rule-label"><span class="rl" id="l-${prefix}${key}"></span><span id="h-${prefix}${key}"></span></span><span class="${CHIP_ROWS.includes(key) ? 'chips' : 'ddhost'}" id="${prefix}${key}"></span></div>`;
  return `<div class="custom-rule-controls" id="rules-${prefix}"><div id="tabs-${prefix}"></div>${(Object.keys(GROUPS) as RuleTab[]).map(group => `<div role="tabpanel" id="panel-${prefix}${group}" aria-labelledby="tab-${prefix}${group}"${group === 'basic' ? '' : ' hidden'}>${group === 'environment' ? `<span class="arena-preview" id="pv-${prefix}arena" aria-hidden="true"></span>` : ''}${GROUPS[group].map(row).join(separator)}</div>`).join(separator)}<div class="cu-reset"><button type="button" class="chip" id="reset-${prefix}"></button></div></div>`;
}

function renderTabs(prefix: string, rules: CustomRules): void {
  const host = $(`tabs-${prefix}`);
  const groups = Object.keys(GROUPS) as RuleTab[];
  if (!activeTabs.has(host)) host.addEventListener('keydown', e => {
    if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) e.stopPropagation();
  });
  const select = (group: RuleTab): void => {
    activeTabs.set(host, group);
    tabRow(host, groups.map(id => ({ id, label: t(`menu.setup.tab.${id}`), elId: `tab-${prefix}${id}`, controls: `panel-${prefix}${id}` })), group, id => select(id as RuleTab));
    host.setAttribute('aria-label', t('menu.setup.rules'));
    host.setAttribute('data-pad-tabs', '');
    if (group === 'environment') arenaPreview($(`pv-${prefix}arena`), rules.arena, rules.daytime);
    for (const id of groups) {
      $(`panel-${prefix}${id}`).hidden = group !== id;
      const changed = GROUPS[id].some(key => {
        const field = FIELDS[key] ?? key as keyof CustomRules;
        return rules[field] !== CUSTOM_DEFAULT[field];
      });
      for (const button of host.querySelectorAll<HTMLElement>(`[data-tab="${id}"]`)) {
        button.setAttribute('data-changed', String(changed));
        button.setAttribute('aria-label', t(`menu.setup.tab.${id}`) + (changed ? `, ${t('menu.tsetup.ruleChanged')}` : ''));
      }
    }
  };
  select(activeTabs.get(host) ?? 'basic');
}

/** True when every modifier has its standard value; `on` is not a modifier. */
export function customRulesAreDefault(rules: CustomRules): boolean {
  return (Object.keys(CUSTOM_DEFAULT) as (keyof CustomRules)[]).every(field => field === 'on' || rules[field] === CUSTOM_DEFAULT[field]);
}

/** Sets every modifier back to `CUSTOM_DEFAULT` (#1965); Custom itself stays as it is. */
export function resetCustomRules(rules: CustomRules): void {
  Object.assign(rules, CUSTOM_DEFAULT, { on: rules.on });
}

/** The rules each reset button writes to: the latest render's, so one listener serves every redraw. */
const resetTargets = new WeakMap<HTMLButtonElement, { rules: CustomRules; onChange(): void }>();

function renderReset(prefix: string, rules: CustomRules, locked: boolean, onChange: () => void): void {
  const button = $(`reset-${prefix}`) as HTMLButtonElement;
  if (!resetTargets.has(button)) button.addEventListener('click', () => {
    const target = resetTargets.get(button);
    if (!target || button.disabled) return;
    resetCustomRules(target.rules);
    target.onChange();
    // The redraw disables the button; keep keyboard and pad focus in the panel on the open tab.
    if (button.disabled) $(`tabs-${prefix}`).querySelector<HTMLElement>('[aria-selected=true]')?.focus({ preventScroll: true });
  });
  resetTargets.set(button, { rules, onChange });
  button.textContent = t('menu.setup.resetRules');
  const off = locked || customRulesAreDefault(rules);
  button.disabled = off;
  button.classList.toggle('off', off);
}

/**
 * Writes the labels and controls of the rows from `customRuleRowsHtml(prefix)` for `rules`. A pick writes into `rules`; the
 * owner saves and redraws through `onChange`. `locked` disables every control, marks each label with the lock and
 * never writes (the pause, a running bracket's copy).
 */
export function renderCustomRuleControls(prefix: string, rules: CustomRules, locked: boolean, onChange: () => void, maxSets = 5): void {
  renderTabs(prefix, rules);
  renderReset(prefix, rules, locked, onChange);
  for (const [key, label, help] of RULE_ROWS) {
    $(`l-${prefix}${key}`).innerHTML = esc(t(label)) + (locked ? LOCK_MARK : '');
    const host = $(`h-${prefix}${key}`);
    if (!host.firstElementChild) mountHelpTip(host, { label, text: help });
  }
  const ruleDropdown = (key: string, options: readonly DropdownOption<number>[], value: number, pick: (v: number) => void): void => {
    dropdown($(prefix + key), options, value, v => { pick(v); onChange(); }, { labelledBy: `l-${prefix}${key}`, disabled: locked, preservePosition: true });
  };
  ruleDropdown('speed', labeled(CC.speed, [ruleLabel('menu.setup.speed.0'), ruleLabel('menu.setup.speed.1'), ruleLabel('menu.setup.speed.2'), ruleLabel('menu.setup.speed.3')]), rules.speed, v => rules.speed = v);
  ruleDropdown('sets', labeled(CC.sets, setsChoices().map(o => o.label)).filter(o => o.value <= maxSets), rules.sets, v => rules.sets = v);
  // Golden point (#1694) decides a set by one point: points and lead do not apply; their stored values stay.
  if (rules.golden) {
    dropdown($(prefix + 'points'), [{ value: rules.points, label: t('menu.setup.notUsed') }], rules.points, () => {}, { labelledBy: `l-${prefix}points`, disabled: true });
    chips($(prefix + 'deuce'), [{ value: rules.deuce, label: t('menu.setup.notUsed') }], rules.deuce, () => {}, true);
  } else {
    ruleDropdown('points', CC.points.map(n => ({ value: n, label: t('menu.setup.to', { n }) })), rules.points, v => rules.points = v);
    chips($(prefix + 'deuce'), labeled(CC.deuce, [t('menu.setup.lead.margin', { n: DEUCE_MARGIN }), t('menu.setup.lead.any')]), rules.deuce, v => { rules.deuce = v; onChange(); }, locked, true);
  }
  ruleDropdown('arena', CC.arena.map(value => ({ value, label: arenaLabel(value), picture: slot => arenaThumb(slot, value) })), rules.arena, v => rules.arena = v);
  ruleDropdown('daytime', labeled(CC.daytime, CC.daytime.map(daytimeLabel)), rules.daytime, v => rules.daytime = v);
  ruleDropdown('grav', labeled(CC.gravity, [ruleLabel('menu.setup.gravity.normal'), ruleLabel('menu.setup.gravity.moon'), ruleLabel('menu.setup.gravity.jupiter')]), rules.gravity, v => rules.gravity = v);
  ruleDropdown('ball', labeled(CC.ball, [ruleLabel('menu.setup.ball.normal'), ruleLabel('menu.setup.ball.huge'), ruleLabel('menu.setup.ball.mini')]), rules.ball, v => rules.ball = v);
  ruleDropdown('touch', labeled(CC.touches, ['1', '2', '3', '∞']), rules.touches, v => rules.touches = v);
  ruleDropdown('net', labeled(CC.net, modifierKeys('net').map(key => t(key))), rules.net, v => rules.net = v);
  ruleDropdown('bounce', labeled(CC.bounce, modifierKeys('bounce').map(key => t(key))), rules.bounce, v => rules.bounce = v);
  ruleDropdown('wobble', labeled(CC.blob, modifierKeys('wobble').map(key => t(key))), rules.blob, v => rules.blob = v);
  chips($(prefix + 'golden'), switchOptions(), rules.golden, v => { rules.golden = v; onChange(); }, locked, true);
  ruleDropdown('time', timeOptions(), rules.time, v => rules.time = v);
  chips($(prefix + 'catchup'), switchOptions(), rules.catchup, v => { rules.catchup = v; onChange(); }, locked, true);
  chips($(prefix + 'speedup'), switchOptions(), rules.speedup, v => { rules.speedup = v; onChange(); }, locked, true);
  ruleDropdown('jump', labeled(CC.jump, modifierKeys('jump').map(key => t(key))), rules.jump, v => rules.jump = v);
}
