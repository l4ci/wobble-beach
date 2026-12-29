import { arenaLabel, daytimeLabel } from './custom-rule-rows';
import { mountHelpTip } from './help-tip';
import { tabRow } from './tab-row';
import { dropdown, type DropdownOption } from './dropdown';
import { arenaPreview, arenaThumb } from './arena-picture';
import { preserveControlPosition, type ChipOption } from './chips';
import { choiceStrip, type StripOption } from './choice-strip';
import { cardRow, sectionHeading, settingCard, tabHead } from './setting-card';
import { toggleSwitch } from './toggle-switch';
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
 * Each screen places the rows with `customRuleRowsHtml(prefix)` and the reset button with `resetButtonHtml(prefix)` in its bottom
 * row, shows both with `showCustomRules` and fills them with `renderCustomRuleControls`; the prefix keeps the ids apart while
 * several screens sit in #cardwrap (solo `cu-`, tournament popup `tcu-`). Row `r-<prefix><key>`, label `l-<prefix><key>`,
 * control host `<prefix><key>`.
 */
const RULE_ROWS: readonly (readonly [key: string, label: TextKey, help: TextKey])[] = [
  ['speed', 'menu.setup.speed', 'menu.setup.help.speed'], ['sets', 'menu.setup.sets', 'menu.setup.help.sets'], ['points', 'menu.setup.points', 'menu.setup.help.points'], ['deuce', 'menu.setup.lead', 'menu.setup.help.deuce'],
  ['arena', 'menu.setup.arena', 'menu.setup.help.arena'], ['daytime', 'menu.setup.daytime', 'menu.setup.help.daytime'],
  ['grav', 'menu.setup.gravity', 'menu.setup.help.grav'], ['ball', 'menu.setup.ballSize', 'menu.setup.help.ball'], ['touch', 'menu.setup.touches', 'menu.setup.help.touch'],
  ['net', 'menu.setup.net', 'menu.setup.help.net'], ['bounce', 'menu.setup.bounce', 'menu.setup.help.bounce'], ['wobble', 'menu.setup.wobble', 'menu.setup.help.wobble'],
  ['golden', 'menu.setup.golden', 'menu.setup.help.golden'], ['time', 'menu.setup.time', 'menu.setup.help.time'], ['catchup', 'menu.setup.catchup', 'menu.setup.help.catchup'],
  ['speedup', 'menu.setup.speedup', 'menu.setup.help.speedup'], ['jump', 'menu.setup.jump', 'menu.setup.help.jump'],
];
/** Two or three options are a joined strip, on and off is a switch (#3075); every other row is a dropdown. */
const STRIP_ROWS: readonly string[] = ['sets', 'deuce'];
const SWITCH_ROWS: readonly string[] = ['golden', 'catchup', 'speedup'];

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
export function customRuleRowsHtml(prefix: string): string {
  const control = (key: string): string => `<span${STRIP_ROWS.includes(key) ? '' : ` class="${SWITCH_ROWS.includes(key) ? 'swhost' : 'ddhost'}"`} id="${prefix}${key}"></span>`;
  const row = (key: string): string => cardRow({ id: `r-${prefix}${key}`, nameId: `l-${prefix}${key}`, helpId: `h-${prefix}${key}`, layout: STRIP_ROWS.includes(key) ? 'wraps' : undefined, control: control(key) });
  const rows: Record<RuleTab, string[]> = {
    basic: GROUPS.basic.map(row),
    // The picture of the chosen arena (#2815) stands beside the rows it shows, or above them in a narrow card.
    environment: [`<div class="arena-rows"><span class="arena-preview" id="pv-${prefix}arena" aria-hidden="true"></span><div>${row('arena')}${row('daytime')}</div></div>`, ...GROUPS.environment.slice(2).map(row)],
    special: GROUPS.special.map(row),
  };
  return `<div class="custom-rule-controls" id="rules-${prefix}">${sectionHeading('menu.setup.custom')}${tabHead(`tabs-${prefix}`)}${(Object.keys(GROUPS) as RuleTab[]).map(group => `<div role="tabpanel" id="panel-${prefix}${group}" aria-labelledby="tab-${prefix}${group}"${group === 'basic' ? '' : ' hidden'}>${settingCard(...rows[group])}</div>`).join('')}</div>`;
}

/** The reset button (#1965) for the bottom row of the screen, left of its main button. */
export const resetButtonHtml = (prefix: string): string => `<button type="button" class="btn" id="reset-${prefix}" hidden></button>`;

/** Shows or hides the custom rules together with their reset button, which stands apart from them. */
export function showCustomRules(prefix: string, on: boolean): void {
  $(`rules-${prefix}`).hidden = $(`reset-${prefix}`).hidden = !on;
}

/** A joined strip that keeps focus and scroll position across the redraw after a pick. Locked, it can be read but not changed. */
export function ruleStrip<const T>(host: HTMLElement, options: readonly StripOption<T>[], value: T, onPick: (v: T) => void, labelledBy: string, locked = false): void {
  choiceStrip(host, options, value, v => {
    if (locked) return;
    preserveControlPosition(host, host.children[options.findIndex(option => option.value === v)] as HTMLButtonElement, () => { onPick(v); });
  }, labelledBy);
  host.classList.toggle('locked', locked);
  if (locked) for (const option of host.children) option.setAttribute('aria-disabled', 'true');
}

/**
 * The tab bar stands in the middle of its panel, so scroll-fade.ts, which measures a bar at the top of a panel, does not see it.
 * This gives `.tab-head` the same values: the piece of the panel's gradient behind it, and its height for the focused rows below it.
 */
function followPanel(host: HTMLElement): void {
  if (typeof ResizeObserver === 'undefined') return;   // the unit tests' DOM doubles have no layout
  const head = host.closest<HTMLElement>('.tab-head')!;
  const place = (): void => {
    const frame = head.closest<HTMLElement>('.cardwrap, .board');
    if (!frame || !head.offsetHeight) return;
    const bar = head.getBoundingClientRect(), zoom = bar.height / head.offsetHeight;
    head.style.setProperty('--panel-h', `${frame.clientHeight}px`);
    head.style.setProperty('--head-y', `${(bar.top - frame.getBoundingClientRect().top) / zoom - frame.clientTop}px`);
    head.parentElement!.style.setProperty('--rule-tabs-h', `${head.offsetHeight}px`);
  };
  const sizes = new ResizeObserver(place);
  sizes.observe(head);
  const scroller = head.closest('.cv, .board-body');
  if (scroller) { sizes.observe(scroller); scroller.addEventListener('scroll', place, { passive: true }); }
}

/** A new tab starts at its top: rows that are already above the place where the bar sticks scroll back to just below it. */
function startAtTop(host: HTMLElement, panel: HTMLElement): void {
  const head = host.closest<HTMLElement>('.tab-head'), scroller = host.closest('.cv, .board-body');
  if (!head || !scroller) return;
  const bar = head.getBoundingClientRect().height, hidden = scroller.getBoundingClientRect().top + bar - panel.getBoundingClientRect().top;
  if (hidden > 0) scroller.scrollTop -= hidden * head.offsetHeight / bar;
}

function renderTabs(prefix: string, rules: CustomRules): void {
  const host = $(`tabs-${prefix}`);
  const groups = Object.keys(GROUPS) as RuleTab[];
  if (!activeTabs.has(host)) {
    host.addEventListener('keydown', e => {
      if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) e.stopPropagation();
    });
    followPanel(host);
  }
  const select = (group: RuleTab): void => {
    activeTabs.set(host, group);
    tabRow(host, groups.map(id => ({ id, label: t(`menu.setup.tab.${id}`), elId: `tab-${prefix}${id}`, controls: `panel-${prefix}${id}` })), group, id => { select(id as RuleTab); startAtTop(host, $(`panel-${prefix}${id}`)); });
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
  button.textContent = t('menu.setup.reset');
  button.setAttribute('aria-label', t('menu.setup.resetRules'));
  button.disabled = locked || customRulesAreDefault(rules);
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
  const strip = <const T extends number | boolean>(key: string, options: readonly StripOption<T>[], value: T, pick: (v: T) => void, off = locked): void => {
    ruleStrip($(prefix + key), options, value, v => { pick(v); onChange(); }, `l-${prefix}${key}`, off);
  };
  const onOff = (key: string, value: boolean, pick: (v: boolean) => void): void => {
    const host = $(prefix + key), button = toggleSwitch(host, value, v => { preserveControlPosition(host, button, () => { pick(v); onChange(); }); }, { labelledBy: `l-${prefix}${key}`, disabled: locked });
  };
  ruleDropdown('speed', labeled(CC.speed, [ruleLabel('menu.setup.speed.0'), ruleLabel('menu.setup.speed.1'), ruleLabel('menu.setup.speed.2'), ruleLabel('menu.setup.speed.3')]), rules.speed, v => rules.speed = v);
  strip('sets', setsChoices().filter(o => o.value <= maxSets), rules.sets, v => rules.sets = v);
  // Golden point (#1694) decides a set by one point: points and lead do not apply; their stored values stay.
  if (rules.golden) {
    dropdown($(prefix + 'points'), [{ value: rules.points, label: t('menu.setup.notUsed') }], rules.points, () => {}, { labelledBy: `l-${prefix}points`, disabled: true });
    strip('deuce', [{ value: rules.deuce, label: t('menu.setup.notUsed') }], rules.deuce, () => {}, true);
  } else {
    ruleDropdown('points', CC.points.map(n => ({ value: n, label: t('menu.setup.to', { n }) })), rules.points, v => rules.points = v);
    strip('deuce', labeled(CC.deuce, [t('menu.setup.lead.margin', { n: DEUCE_MARGIN }), t('menu.setup.lead.any')]), rules.deuce, v => rules.deuce = v);
  }
  ruleDropdown('arena', CC.arena.map(value => ({ value, label: arenaLabel(value), picture: slot => arenaThumb(slot, value) })), rules.arena, v => rules.arena = v);
  ruleDropdown('daytime', labeled(CC.daytime, CC.daytime.map(daytimeLabel)), rules.daytime, v => rules.daytime = v);
  ruleDropdown('grav', labeled(CC.gravity, [ruleLabel('menu.setup.gravity.normal'), ruleLabel('menu.setup.gravity.moon'), ruleLabel('menu.setup.gravity.jupiter')]), rules.gravity, v => rules.gravity = v);
  ruleDropdown('ball', labeled(CC.ball, [ruleLabel('menu.setup.ball.normal'), ruleLabel('menu.setup.ball.huge'), ruleLabel('menu.setup.ball.mini')]), rules.ball, v => rules.ball = v);
  ruleDropdown('touch', labeled(CC.touches, ['1', '2', '3', '∞']), rules.touches, v => rules.touches = v);
  ruleDropdown('net', labeled(CC.net, modifierKeys('net').map(key => t(key))), rules.net, v => rules.net = v);
  ruleDropdown('bounce', labeled(CC.bounce, modifierKeys('bounce').map(key => t(key))), rules.bounce, v => rules.bounce = v);
  ruleDropdown('wobble', labeled(CC.blob, modifierKeys('wobble').map(key => t(key))), rules.blob, v => rules.blob = v);
  onOff('golden', rules.golden, v => rules.golden = v);
  ruleDropdown('time', CC.time.map(n => ({ value: n, label: n ? t('menu.setup.time.seconds', { n }) : t('menu.setup.off') })), rules.time, v => rules.time = v);
  onOff('catchup', rules.catchup, v => rules.catchup = v);
  onOff('speedup', rules.speedup, v => rules.speedup = v);
  ruleDropdown('jump', labeled(CC.jump, modifierKeys('jump').map(key => t(key))), rules.jump, v => rules.jump = v);
}
