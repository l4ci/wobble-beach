import type { CustomRules, RuleInputs } from '../config/rules';
import { CUSTOM_DEFAULT } from '../config/rules';
import type { TextKey } from '../i18n/keys';
import { CAREER, CAREER_LENGTH, CAREER_OPPONENTS, careerIndex, type CareerOpponent } from '../data/career';

/**
 * Career progress (#1725): the step is the number of ladder opponents beaten in order, 0 to `CAREER_LENGTH`. Pure, no clock,
 * no browser: the client's settlement and (later) the server's ticket check apply the same rule.
 */
export type CareerSlot = 'beaten' | 'next' | 'locked';

export interface CareerView {
  /** The step the view was built from, read as the nearest valid step. */
  step: number;
  leagues: { id: string; opponents: { opponent: CareerOpponent; state: CareerSlot }[] }[];
  /** The opponent to play now; null once the career is complete. */
  next: CareerOpponent | null;
  complete: boolean;
}

/** A stored or claimed step as the nearest valid one: rounded, then clamped to 0..`CAREER_LENGTH`; NaN is 0. */
export function clampCareerStep(step: number): number {
  return Number.isNaN(step) ? 0 : Math.min(CAREER_LENGTH, Math.max(0, Math.round(step)));
}

const slotOf = (index: number, step: number): CareerSlot => index < step ? 'beaten' : index === step ? 'next' : 'locked';

export function careerState(step: number): CareerView {
  const s = clampCareerStep(step);
  let i = 0;
  const leagues = CAREER.map(l => ({ id: l.id, opponents: l.opponents.map(opponent => ({ opponent, state: slotOf(i++, s) })) }));
  const next = CAREER_OPPONENTS[s] ?? null;
  return { step: s, leagues, next, complete: next === null };
}

/** The outcome of a career match: the new step and the first-win gold to pay, or a refusal (the opponent is not open yet, or unknown). */
export type CareerResult = { ok: true; step: number; gold: number } | { ok: false; reason: 'locked' | 'unknown' };

/**
 * One finished match against `opponentId` at `step`: a win over the next opponent advances by one and pays its first-win gold;
 * a win over a beaten one and any loss change nothing; a locked or unknown opponent is refused, won or lost.
 */
export function careerAdvance(step: number, opponentId: string, won: boolean): CareerResult {
  const s = clampCareerStep(step), index = careerIndex(opponentId);
  if (index < 0) return { ok: false, reason: 'unknown' };
  if (index > s) return { ok: false, reason: 'locked' };
  if (!won || index < s) return { ok: true, step: s, gold: 0 };
  return { ok: true, step: s + 1, gold: CAREER_OPPONENTS[index]!.firstWinGold };
}

/** The rule inputs of a match against `o`: its own rules, one set mode, no turbo. Never the player's settings. */
export function careerRuleInputs(o: CareerOpponent): RuleInputs {
  return { mode: 'bot', custom: { ...o.rules }, turbo: false, setsMode: 1 };
}

/** Rule lines the career names, in display order; a boss rule outside this table would go unnamed (the table test pins every boss). */
const RULE_LINES: readonly { key: Exclude<keyof CustomRules, 'on'>; text: TextKey; param: 'n' | 'value' | null }[] = [
  { key: 'sets', text: 'screens.career.rule.sets', param: 'n' },
  { key: 'points', text: 'screens.career.rule.points', param: 'n' },
  { key: 'net', text: 'screens.career.rule.net', param: null },
  { key: 'catchup', text: 'screens.career.rule.catchup', param: null },
  { key: 'speedup', text: 'screens.career.rule.speedup', param: null },
  { key: 'speed', text: 'screens.career.rule.speed', param: 'value' },
  { key: 'jump', text: 'screens.career.rule.jump', param: 'value' },
];

/** The text keys (with their parameter) of every non-default rule of `o`; empty for a regular opponent. */
export function careerRuleLines(o: CareerOpponent): { key: TextKey; params: Record<string, number> }[] {
  if (!o.rules.on) return [];
  return RULE_LINES.filter(l => o.rules[l.key] !== CUSTOM_DEFAULT[l.key])
    .map(l => ({ key: l.text, params: l.param ? { [l.param]: Number(o.rules[l.key]) } : {} }));
}
