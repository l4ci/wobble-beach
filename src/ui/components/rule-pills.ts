import { arenaLabel, daytimeLabel } from './custom-rule-rows';
import type { ChallengeRules } from '@wobble/shared/protocol';
import { CUSTOM_CHOICES as CC, CUSTOM_DEFAULT, customOn, type CustomRules, type RuleInputs } from '../../config/rules';
import { TOUCHES_UNLIMITED } from '../../config/constants';
import { t, type TextKey } from '../../i18n';
import type { ChipOption } from './chips';
import { icon } from './icon';
import { matchLengthLabel, ruleLabel } from './rule-icons';
import { esc } from '../dom';

/** One display-only rule pill: plain text plus an optional drawing; `changed` marks a rule that differs from Standard. */
export type RulePill = Pick<ChipOption<unknown>, 'label' | 'icon'> & { changed?: boolean };

/** `label` with the drawing of the rule's menu choice or of the rule itself (`choiceKey`), if it has one. */
const pill = (label: string, choiceKey?: TextKey): RulePill => ({ label, ...(choiceKey ? { icon: ruleLabel(choiceKey).icon } : {}) });
/** The menu key of choice `value` in `choices` (`<prefix>.<index>` or the named keys), for its drawing. */
const choiceKey = (choices: readonly number[], value: number, keys: readonly TextKey[]): TextKey | undefined => keys[choices.indexOf(value)];
const sets = (n: number): RulePill => pill(matchLengthLabel(n));

/**
 * The Custom rules in menu order, each worded as a pill and paired with whether it differs from `CUSTOM_DEFAULT`. The first
 * seven are always listed; the later ones (#1691 to #1698) only while changed, so a standard line stays short.
 */
function customPills(c: CustomRules): (readonly [RulePill, boolean])[] {
  const d = CUSTOM_DEFAULT;
  return [
    [pill(t('online.rule.speed', { n: c.speed }), choiceKey(CC.speed, c.speed, ['menu.setup.speed.0', 'menu.setup.speed.1', 'menu.setup.speed.2', 'menu.setup.speed.3'])), c.speed !== d.speed],
    [sets(c.sets), c.sets !== d.sets],
    // Golden point (#1694): points and lead do not apply, so they are not listed.
    ...(c.golden ? [] : [
      [pill(t('menu.setup.to', { n: c.points })), c.points !== d.points] as const,
      [pill(t(c.deuce ? 'online.rule.leadOn' : 'online.rule.leadOff')), c.deuce !== d.deuce] as const,
    ]),
    [pill(t('online.rule.gravity', { n: c.gravity }), choiceKey(CC.gravity, c.gravity, ['menu.setup.gravity.normal', 'menu.setup.gravity.moon', 'menu.setup.gravity.jupiter'])), c.gravity !== d.gravity],
    [pill(t('online.rule.ball', { n: c.ball }), choiceKey(CC.ball, c.ball, ['menu.setup.ball.normal', 'menu.setup.ball.huge', 'menu.setup.ball.mini'])), c.ball !== d.ball],
    [pill(t('online.rule.touches', { n: c.touches >= TOUCHES_UNLIMITED ? '∞' : c.touches })), c.touches !== d.touches],
    ...(c.net !== d.net ? [[pill(t('online.rule.net', { n: c.net }), 'menu.setup.net'), true] as const] : []),
    ...(c.bounce !== d.bounce ? [[pill(t('online.rule.bounce', { n: c.bounce }), 'menu.setup.bounce'), true] as const] : []),
    ...(c.blob !== d.blob ? [[pill(t('online.rule.wobble', { n: c.blob }), 'menu.setup.wobble'), true] as const] : []),
    ...(c.golden ? [[pill(t('menu.setup.golden')), true] as const] : []),
    ...(c.time ? [[pill(t('online.rule.time', { n: c.time }), 'menu.setup.time'), true] as const] : []),
    ...(c.catchup ? [[pill(t('menu.setup.catchup'), 'menu.setup.catchup'), true] as const] : []),
    ...(c.speedup ? [[pill(t('menu.setup.speedup'), 'menu.setup.speedup'), true] as const] : []),
    ...(c.arena ? [[pill(arenaLabel(c.arena)), true] as const] : []),
    ...(c.daytime ? [[pill(daytimeLabel(c.daytime)), true] as const] : []),
    ...(c.jump !== d.jump ? [[pill(t('online.rule.jump', { n: c.jump }), 'menu.setup.jump'), true] as const] : []),
  ];
}

/** One pill per rule that differs from the default online rules (Normal speed, one set, default custom values), in menu order. */
export function ruleChanges(r: RuleInputs): RulePill[] {
  if (!customOn(r)) return [
    ...(r.moves !== undefined && !r.team ? [pill(t('menu.mode.playtest'))] : []),
    ...(r.turbo ? [pill(t('online.rule.turbo'), 'menu.setup.speedTurbo')] : []),
    ...(r.setsMode !== 1 ? [sets(r.setsMode)] : []),
  ];
  return customPills(r.custom).filter(([, changed]) => changed).map(([p]) => p);
}

/** Every Custom rule as a pill (#1667: the tournament's rule line), a rule that differs from Standard marked `changed`. */
export function customRulePills(c: CustomRules): RulePill[] {
  return customPills(c).map(([p, changed]) => ({ ...p, changed }));
}

/**
 * The pills as markup (empty for no pill): 24 px, display only, never a control. Labels are escaped; drawings are decoration.
 * A changed pill is marked twice besides its colour (#1667, WCAG 1.4.1): a dot before it and a word for screen readers.
 */
export function rulePills(pills: readonly RulePill[]): string {
  return pills.map(p => `<span class="pill${p.changed ? ' changed' : ''}">${p.changed ? '<span class="pill-mark" aria-hidden="true"></span>' : ''}${p.icon ? `<span class="inline-icon" data-icon="${p.icon.id}">${icon(p.icon.id, p.icon.registry)}</span> ` : ''}${esc(p.label)}${p.changed ? `<span class="sr-only">, ${esc(t('menu.tsetup.ruleChanged'))}</span>` : ''}</span>`).join('');
}

/** The rules of a tournament room in one line: speed and length, or what the Custom rules change. */
export function tourRuleLine(rules: ChallengeRules): string {
  const changes = ruleChanges({ ...rules, mode: 'online' });
  const pills = !rules.custom.on ? [{ label: t(rules.turbo ? 'menu.setup.speedTurbo' : 'menu.setup.speedNormal') }, { label: matchLengthLabel(rules.setsMode) }] : changes.length ? changes : customRulePills(rules.custom);
  return pills.map(p => p.label).join(' · ');
}

/** The rules of a tournament room: every Custom rule, or the length and the speed. */
export const tourRulePills = (rules: ChallengeRules): string =>
  rulePills(rules.custom.on ? customRulePills(rules.custom) : [{ label: matchLengthLabel(rules.setsMode) }, { label: t(rules.turbo ? 'menu.setup.speedTurbo' : 'menu.setup.speedNormal') }]);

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
