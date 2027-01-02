import { mountHelpTip } from './help-tip';
import { tabRow } from './tab-row';
import { dropdown, type DropdownOption } from './dropdown';
import { arenaPreview, arenaThumb } from './arena-picture';
import { preserveControlPosition } from './chips';
import { choiceStrip, type StripOption } from './choice-strip';
import { cardRow, sectionHeading, settingCard, tabHead } from './setting-card';
import { toggleSwitch } from './toggle-switch';
import { ruleChoice, ruleTitleKey, setsChoices } from './rule-names';
import { icon } from './icon';
import { registry as marks } from '../../render/icons/mark-registry';
import { CUSTOM_CHOICES as CC, CUSTOM_DEFAULT, type CustomRules } from '../../config/rules';
import { t, type TextKey } from '../../i18n';
import { $, esc } from '../dom';

/**
 * The shared Custom rule controls (#1667): one implementation for solo setup, tournament rules and the online lobby.
 * Each screen places the rows with `customRuleRowsHtml(prefix)` and the reset button with `resetButtonHtml(prefix)` in its bottom
 * row, shows both with `showCustomRules` and fills them with `renderCustomRuleControls`; the prefix keeps the ids apart while
 * several screens sit in #cardwrap (solo `cu-`, tournament popup `tcu-`). Row `r-<prefix><key>`, label `l-<prefix><key>`,
 * control host `<prefix><key>`.
 */
const RULE_ROWS: readonly (readonly [key: string, field: keyof typeof CC, help: TextKey])[] = [
  ['speed', 'speed', 'menu.setup.help.speed'], ['sets', 'sets', 'menu.setup.help.sets'], ['points', 'points', 'menu.setup.help.points'], ['deuce', 'deuce', 'menu.setup.help.deuce'],
  ['arena', 'arena', 'menu.setup.help.arena'], ['daytime', 'daytime', 'menu.setup.help.daytime'],
  ['grav', 'gravity', 'menu.setup.help.grav'], ['ball', 'ball', 'menu.setup.help.ball'], ['touch', 'touches', 'menu.setup.help.touch'],
  ['net', 'net', 'menu.setup.help.net'], ['bounce', 'bounce', 'menu.setup.help.bounce'], ['wobble', 'blob', 'menu.setup.help.wobble'],
  ['golden', 'golden', 'menu.setup.help.golden'], ['time', 'time', 'menu.setup.help.time'], ['catchup', 'catchup', 'menu.setup.help.catchup'],
  ['speedup', 'speedup', 'menu.setup.help.speedup'], ['jump', 'jump', 'menu.setup.help.jump'],
];
/** Two or three options are a joined strip, on and off is a switch (#3075); every other row is a dropdown. */
const STRIP_ROWS: readonly string[] = ['sets', 'deuce'];
const SWITCH_ROWS: readonly string[] = ['golden', 'catchup', 'speedup'];

/** The lock mark a rule label carries where the rules cannot change (the pause, a running bracket). */
export const LOCK_MARK = `<span class="lockmark" aria-hidden="true">${icon('mark:lock', marks)}</span>`;

/** The offered values of one rule as options, each with its words and drawing. */
const choices = <K extends keyof typeof CC>(field: K) => (CC[field] as unknown as readonly CustomRules[K][]).map(value => {
  const { label, icon } = ruleChoice(field, value);
  return { value, label, ...(icon ? { icon } : {}) };
});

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
export const resetButtonHtml = (prefix: string): string => `<button type="button" class="btn" id="reset-${prefix}" data-foot-icon="reset" hidden></button>`;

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
  button.textContent = t('menu.setup.reset');
  button.setAttribute('aria-label', t('menu.setup.resetRules'));
  button.title = t('menu.setup.resetRules');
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
  for (const [key, field, help] of RULE_ROWS) {
    const label = ruleTitleKey(field);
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
  ruleDropdown('speed', choices('speed'), rules.speed, v => rules.speed = v);
  strip('sets', setsChoices().filter(o => o.value <= maxSets), rules.sets, v => rules.sets = v);
  // Golden point (#1694) decides a set by one point: points and lead do not apply; their stored values stay.
  if (rules.golden) {
    dropdown($(prefix + 'points'), [{ value: rules.points, label: t('menu.setup.notUsed') }], rules.points, () => {}, { labelledBy: `l-${prefix}points`, disabled: true });
    strip('deuce', [{ value: rules.deuce, label: t('menu.setup.notUsed') }], rules.deuce, () => {}, true);
  } else {
    ruleDropdown('points', choices('points'), rules.points, v => rules.points = v);
    strip('deuce', choices('deuce'), rules.deuce, v => rules.deuce = v);
  }
  ruleDropdown('arena', choices('arena').map(o => ({ ...o, picture: (slot: HTMLElement) => arenaThumb(slot, o.value) })), rules.arena, v => rules.arena = v);
  ruleDropdown('daytime', choices('daytime'), rules.daytime, v => rules.daytime = v);
  ruleDropdown('grav', choices('gravity'), rules.gravity, v => rules.gravity = v);
  ruleDropdown('ball', choices('ball'), rules.ball, v => rules.ball = v);
  ruleDropdown('touch', choices('touches'), rules.touches, v => rules.touches = v);
  ruleDropdown('net', choices('net'), rules.net, v => rules.net = v);
  ruleDropdown('bounce', choices('bounce'), rules.bounce, v => rules.bounce = v);
  ruleDropdown('wobble', choices('blob'), rules.blob, v => rules.blob = v);
  onOff('golden', rules.golden, v => rules.golden = v);
  ruleDropdown('time', choices('time'), rules.time, v => rules.time = v);
  onOff('catchup', rules.catchup, v => rules.catchup = v);
  onOff('speedup', rules.speedup, v => rules.speedup = v);
  ruleDropdown('jump', choices('jump'), rules.jump, v => rules.jump = v);
}
