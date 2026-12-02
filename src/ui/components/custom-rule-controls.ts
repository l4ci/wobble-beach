import { dropdown, type DropdownOption } from './dropdown';
import { chips, type ChipOption } from './chips';
import { ruleLabel } from './rule-icons';
import { modifierKeys } from '../text-keys';
import { icon } from './icon';
import { registry as marks } from '../../render/icons/mark-registry';
import { CUSTOM_CHOICES as CC, type CustomRules } from '../../config/rules';
import { DEUCE_MARGIN } from '../../config/constants';
import { t, type TextKey } from '../../i18n';
import { $, esc } from '../dom';

/**
 * The fifteen Custom rule controls (#1667): one implementation for the solo match setup and the tournament rules popup.
 * Each screen places the rows with `customRuleRowsHtml(prefix)` and fills them with `renderCustomRuleControls`; the prefix
 * keeps the ids apart while both screens sit in #cardwrap (solo `cu-`, tournament popup `tcu-`). Row `r-<prefix><key>`,
 * label `l-<prefix><key>`, control host `<prefix><key>`.
 */
const RULE_ROWS: readonly (readonly [key: string, label: TextKey])[] = [
  ['speed', 'menu.setup.speed'], ['sets', 'menu.setup.sets'], ['points', 'menu.setup.points'], ['deuce', 'menu.setup.lead'],
  ['grav', 'menu.setup.gravity'], ['ball', 'menu.setup.ballSize'], ['touch', 'menu.setup.touches'],
  ['net', 'menu.setup.net'], ['bounce', 'menu.setup.bounce'], ['wobble', 'menu.setup.wobble'],
  ['golden', 'menu.setup.golden'], ['time', 'menu.setup.time'], ['catchup', 'menu.setup.catchup'],
  ['speedup', 'menu.setup.speedup'], ['jump', 'menu.setup.jump'],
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
  if (values.length !== labels.length) throw new Error(`labeled: ${values.length} Werte, ${labels.length} Beschriftungen`);
  return values.map((value, i) => {
    const label = labels[i];
    return { value, ...(typeof label === 'string' ? { label } : label) };
  });
};

/** The fifteen rows (class `row cu`), empty; the two-option rows are chips, the others dropdowns. */
export function customRuleRowsHtml(prefix: string, separator = '\n      '): string {
  return RULE_ROWS.map(([key]) => `<div class="row cu" id="r-${prefix}${key}"><span class="rl" id="l-${prefix}${key}"></span><span class="${CHIP_ROWS.includes(key) ? 'chips' : 'ddhost'}" id="${prefix}${key}"></span></div>`).join(separator);
}

/**
 * Writes the labels and controls of the rows from `customRuleRowsHtml(prefix)` for `rules`. A pick writes into `rules`; the
 * screen redraws through the chips' after-pick hook. `locked` disables every control, marks each label with the lock and
 * never writes (the pause, a running bracket's copy).
 */
export function renderCustomRuleControls(prefix: string, rules: CustomRules, locked: boolean): void {
  for (const [key, label] of RULE_ROWS) $(`l-${prefix}${key}`).innerHTML = esc(t(label)) + (locked ? LOCK_MARK : '');
  const ruleDropdown = (key: string, options: readonly DropdownOption<number>[], value: number, pick: (v: number) => void): void => {
    dropdown($(prefix + key), options, value, pick, { labelledBy: `l-${prefix}${key}`, disabled: locked, preservePosition: true });
  };
  ruleDropdown('speed', labeled(CC.speed, [ruleLabel('menu.setup.speed.0'), ruleLabel('menu.setup.speed.1'), ruleLabel('menu.setup.speed.2'), ruleLabel('menu.setup.speed.3')]), rules.speed, v => rules.speed = v);
  ruleDropdown('sets', labeled(CC.sets, [t('menu.setup.oneSet'), t('menu.setup.bo3'), t('menu.setup.bo5')]), rules.sets, v => rules.sets = v);
  // Golden point (#1694) decides a set by one point: points and lead do not apply; their stored values stay.
  if (rules.golden) {
    dropdown($(prefix + 'points'), [{ value: rules.points, label: t('menu.setup.notUsed') }], rules.points, () => {}, { labelledBy: `l-${prefix}points`, disabled: true });
    chips($(prefix + 'deuce'), [{ value: rules.deuce, label: t('menu.setup.notUsed') }], rules.deuce, () => {}, true);
  } else {
    ruleDropdown('points', CC.points.map(n => ({ value: n, label: t('menu.setup.to', { n }) })), rules.points, v => rules.points = v);
    chips($(prefix + 'deuce'), labeled(CC.deuce, [t('menu.setup.lead.margin', { n: DEUCE_MARGIN }), t('menu.setup.lead.any')]), rules.deuce, v => rules.deuce = v, locked, true);
  }
  ruleDropdown('grav', labeled(CC.gravity, [ruleLabel('menu.setup.gravity.normal'), ruleLabel('menu.setup.gravity.moon'), ruleLabel('menu.setup.gravity.jupiter')]), rules.gravity, v => rules.gravity = v);
  ruleDropdown('ball', labeled(CC.ball, [ruleLabel('menu.setup.ball.normal'), ruleLabel('menu.setup.ball.huge'), ruleLabel('menu.setup.ball.mini')]), rules.ball, v => rules.ball = v);
  ruleDropdown('touch', labeled(CC.touches, ['1', '2', '3', '∞']), rules.touches, v => rules.touches = v);
  ruleDropdown('net', labeled(CC.net, modifierKeys('net').map(key => t(key))), rules.net, v => rules.net = v);
  ruleDropdown('bounce', labeled(CC.bounce, modifierKeys('bounce').map(key => t(key))), rules.bounce, v => rules.bounce = v);
  ruleDropdown('wobble', labeled(CC.blob, modifierKeys('wobble').map(key => t(key))), rules.blob, v => rules.blob = v);
  chips($(prefix + 'golden'), switchOptions(), rules.golden, v => rules.golden = v, locked, true);
  ruleDropdown('time', timeOptions(), rules.time, v => rules.time = v);
  chips($(prefix + 'catchup'), switchOptions(), rules.catchup, v => rules.catchup = v, locked, true);
  chips($(prefix + 'speedup'), switchOptions(), rules.speedup, v => rules.speedup = v, locked, true);
  ruleDropdown('jump', labeled(CC.jump, modifierKeys('jump').map(key => t(key))), rules.jump, v => rules.jump = v);
}
