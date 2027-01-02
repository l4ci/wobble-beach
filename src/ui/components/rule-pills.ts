import type { ChallengeRules } from '@wobble/shared/protocol';
import { CUSTOM_DEFAULT, customOn, type CustomRules, type RuleInputs } from '../../config/rules';
import { t } from '../../i18n';
import { icon } from './icon';
import { matchLengthLabel, presetSpeed, rulePill, type RuleName } from './rule-names';
import { esc } from '../dom';

/** One display-only rule pill: plain text plus an optional drawing; `changed` marks a rule that differs from Standard. */
export type RulePill = RuleName & { changed?: boolean };

const sets = (n: number): RulePill => ({ label: matchLengthLabel(n) });

/** The fields in the order of their pills; from `net` on, a pill is listed only while its rule differs from the default. */
const ALWAYS = ['speed', 'sets', 'points', 'deuce', 'gravity', 'ball', 'touches'] as const;
const WHEN_CHANGED = ['net', 'bounce', 'blob', 'golden', 'time', 'catchup', 'speedup', 'arena', 'daytime', 'jump'] as const;

/**
 * The Custom rules in menu order, each worded as a pill and paired with whether it differs from `CUSTOM_DEFAULT`. The first
 * seven are always listed; the later ones (#1691 to #1698) only while changed, so a standard line stays short.
 */
function customPills(c: CustomRules): (readonly [RulePill, boolean])[] {
  const one = (k: (typeof ALWAYS | typeof WHEN_CHANGED)[number]) => [rulePill(k, c[k]), c[k] !== CUSTOM_DEFAULT[k]] as const;
  return [
    // Golden point (#1694): points and lead do not apply, so they are not listed.
    ...ALWAYS.filter(k => !c.golden || (k !== 'points' && k !== 'deuce')).map(one),
    ...WHEN_CHANGED.filter(k => c[k] !== CUSTOM_DEFAULT[k]).map(one),
  ];
}

/** One pill per rule that differs from the default online rules (Normal speed, one set, default custom values), in menu order. */
export function ruleChanges(r: RuleInputs): RulePill[] {
  if (!customOn(r)) return [
    ...(r.moves !== undefined && !r.team ? [{ label: t('menu.mode.playtest') }] : []),
    ...(r.turbo ? [{ ...presetSpeed(true), label: t('online.rule.turbo') }] : []),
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
