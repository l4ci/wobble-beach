import { eventForWeek, readCustomChoice, type CustomField } from '@wobble/shared/protocol';
import { CUSTOM_DEFAULT, customOn, effSets, speedFactor, type CustomRules, type RuleInputs } from '../config/rules';
import { RUN_WIN_STEP, runStart } from '../config/run-bonuses';
import type { QuestInstance, QuestMatchCapture, QuestMatchResult } from '../config/quests';
import { baseItemId } from '../data/items';
import { questDefinition } from './quest-catalogue';

/**
 * Custom rule values a standard quest accepts besides the defaults (#1946, list approved by the maintainer): changes that keep
 * the match a normal full-length game. Every other value of every rule blocks. No career rule: a boss counts through its rules.
 */
export const QUEST_MILD_CUSTOM: { readonly [K in keyof CustomRules]?: readonly CustomRules[K][] } = {
  sets: [1, 3, 5], points: [15, 21, 25], speed: [1.25], net: [1.3], catchup: [true], speedup: [true], jump: [1.25],
};

/** The speed factor of a Turbo match; a mild Custom match at this speed counts as Turbo for D08 (#1946). */
const TURBO_SPEED = 1.25;

/** True when Custom rules are off, or differ from the defaults only in values `QUEST_MILD_CUSTOM` allows. A field a stored match lacks plays as its default. */
export function mildCustom(r: RuleInputs): boolean {
  if (!customOn(r)) return true;
  return (Object.keys(CUSTOM_DEFAULT) as (keyof CustomRules)[]).every(k => {
    const value = r.custom[k] ?? CUSTOM_DEFAULT[k];
    return k === 'on' || value === CUSTOM_DEFAULT[k] || (QUEST_MILD_CUSTOM[k] as readonly unknown[] | undefined)?.includes(value) === true;
  });
}

/**
 * A quest names a rule value and a match plays one. The retired Moon gravity (0.55, #2492) and its replacement (0.7) are the same
 * choice: a server row drawn before the change keeps 0.55 and its client plays 0.7, or a released client plays 0.55 against a row drawn at 0.7.
 */
const sameRuleValue = (rule: CustomField, played: unknown, named: unknown): boolean => readCustomChoice(rule, played) === readCustomChoice(rule, named);

/**
 * Whether a match of this shape can count for the quest at all, before the end kind and the metric are read.
 * Each row owns its eligibility; there is deliberately no global Custom policy. The help texts derive the
 * modes a quest does not count in from this function (see quest-modes.ts), so every rule lives here only. The server settles
 * with this function too (`@wobble/shared/match`), so a rule changed here changes client and server alike. `anyCustom` quests (#2587)
 * pass the Custom check: each Custom value counts.
 */
export function questEligible(q: QuestInstance, match: QuestMatchCapture): boolean {
  const def = questDefinition(q.typeId);
  if (!def || def.restriction === 'visit' || match.rules.mode === 'bots') {
    return false;
  }
  const custom = customOn(match.rules);
  const bot = match.rules.mode === 'bot';
  const id = q.typeId;
  if (def.restriction === 'event') return eventMatch(q, match);
  if (def.restriction === 'run') return bot && match.rules.run !== undefined;
  if (def.restriction === 'standard' && !mildCustom(match.rules)) {
    return false;
  }
  if ((def.restriction === 'guarded' || def.restriction === 'custom') && custom && match.rules.custom.points < 15) {
    return false;
  }
  if (def.restriction === 'custom'
    && (!custom || !q.params.rule || !sameRuleValue(q.params.rule, match.rules.custom[q.params.rule], q.params.value))) {
    return false;
  }
  if ((id === 'D04' || id === 'W03' || id === 'W04') && !bot) {
    return false;
  }
  if (id === 'D04' && match.botLevel !== q.params.botLevel) {
    return false;
  }
  if (id === 'D05' && match.loadout.color !== q.params.color) {
    return false;
  }
  // #2490: any colour of the named item counts; a target saved as a colour (`cap:rot`) names its base item too.
  if (id === 'D06' && (!q.params.item || !match.loadout.items.some(worn => baseItemId(worn) === baseItemId(q.params.item!)))) {
    return false;
  }
  if (id === 'D07' && match.loadout.ball !== q.params.ball) {
    return false;
  }
  // The speed the match plays (#1946): the Turbo setting, or Custom speed 1.25 (Custom rules ignore the Turbo setting).
  if (id === 'D08' && speedFactor(match.rules) !== TURBO_SPEED) {
    return false;
  }
  // The sets the match plays: Custom sets when Custom rules are on (#1946), else the sets setting.
  if (id === 'D12' && effSets(match.rules) !== 3) {
    return false;
  }
  return true;
}

/**
 * W15 (#1586): a match the event the quest names admitted (the capture's `event`, never rules alone, so a Custom match with the
 * same rules does not count), against a bot at any level or online, played under exactly that event's rules.
 */
function eventMatch(q: QuestInstance, match: QuestMatchCapture): boolean {
  const e = match.event;
  if (!e || e.weekId !== q.params.eventWeek || e.eventId !== q.params.eventId) return false;
  if (match.rules.mode !== 'bot' && match.rules.mode !== 'online') return false;
  const event = eventForWeek(e.weekId);
  if (!event || event.eventId !== e.eventId || match.rules.turbo || match.rules.setsMode !== 1) return false;
  return Object.entries(event.rules).every(([key, value]) => match.rules.custom[key as keyof typeof match.rules.custom] === value);
}

/**
 * The match of a Bonus Run in which a quest counts (#3099): the run as a whole is one match, counted with its first one, and one
 * win, counted with its third; null: each match of the run counts for itself. D04 is one of these although it counts matches: its
 * bot level may come only later in the run, and one match is all it asks for. D20 (#3100) asks for two wins in the run, so its
 * second one counts. A Second Chance comes only after the third win, so none of these matches is played twice.
 */
export function questRunStep(typeId: QuestInstance['typeId']): number | null {
  if (typeId === 'D20') return 2;
  const metric = questDefinition(typeId)?.metric;
  return metric === 'matches' && typeId !== 'D04' ? 1 : metric === 'wins' || metric === 'sets' ? RUN_WIN_STEP : null;
}

export function questIncrement(q: QuestInstance, match: QuestMatchCapture, result: QuestMatchResult): number | string {
  const def = questDefinition(q.typeId);
  if (!def || (result.endKind !== 'normal' && result.endKind !== 'giveup') || result.replay || !questEligible(q, match)) {
    return 0;
  }
  const side = match.side, givenUp = result.endKind === 'giveup';
  // A given-up match counts what was played (#2410): never a match played or won, a colour or a bot level.
  if (givenUp && !['points', 'sets', 'touches', 'smashes'].includes(def.metric)) {
    return 0;
  }
  const { run } = match.rules, runStep = run ? questRunStep(q.typeId) : null;
  if (run && runStep !== null && run.step !== runStep) {
    return 0;
  }
  switch (def.metric) {
    case 'points':
      return Math.max(0, result.setScores.reduce((n, s) => n + s[side], 0) + (givenUp ? result.open?.[side] ?? 0 : 0) - (run ? runStart(run)[side] : 0));
    case 'sets':
      return result.setScores.filter(s => s[side] > s[side === 0 ? 1 : 0]).length;
    case 'wins':
      return result.winner === side ? 1 : 0;
    case 'touches':
      return result.touches[side];
    case 'smashes':
      return result.smashes[side];
    case 'colors':
      return match.loadout.color;
    case 'levels':
      return match.botLevel === undefined ? 0 : String(match.botLevel);
    default:
      return 1;
  }
}
