import { CUSTOM_DEFAULT, type GameMode } from '../config/rules';
import type { QuestInstance, QuestMatchCapture } from '../config/quests';
import { questEligible } from './quest-progress';

/** Modes in the order the help text lists them. */
export const QUEST_MODES: readonly GameMode[] = ['bot', '2p', 'tournament', 'online', 'bots'];

export type QuestCustomRule = 'crossed' | 'min-points' | 'mild' | 'any' | 'required' | 'none';
export interface QuestModeRules {
  /** Modes in which the quest never counts. */
  crossed: readonly GameMode[];
  /** Custom rules: never counts with them, counts from 15 points per set, counts with mild ones only (#1946), counts with each Custom match (#2587), counts only with them, or not applicable. */
  custom: QuestCustomRule;
}

const CUSTOM_MODES: readonly GameMode[] = ['bot', '2p', 'online'];
type CustomState = 'off' | 'low' | 'ok' | 'blocked';

/**
 * A match that meets every parameter of the quest, played in `mode` with Custom rules off, set too low, set as the quest needs,
 * or set as the quest needs plus a rule no standard quest accepts (gravity, see `QUEST_MILD_CUSTOM`).
 */
function probe(q: QuestInstance, mode: GameMode, custom: CustomState): QuestMatchCapture {
  // Best of 3 and Turbo speed either way (`setsMode`/`turbo` and Custom `sets`/`speed`), so D12 and D08 read the same match with Custom rules on.
  const rules = { ...CUSTOM_DEFAULT, on: custom !== 'off', sets: 3, speed: 1.25, points: custom === 'low' ? 10 : 15, gravity: custom === 'blocked' ? 1.4 : 1 };
  if (q.params.rule) rules[q.params.rule] = q.params.value!;
  return {
    matchId: 'probe', profileId: 'probe', side: 0, sequence: 0, instanceIds: [],
    rules: { mode, turbo: true, setsMode: 3, custom: rules },
    loadout: { color: q.params.color ?? '', items: q.params.item ? [q.params.item] : [], ball: q.params.ball ?? '' },
    botLevel: q.params.botLevel ?? 0,
  };
}

const countsIn = (q: QuestInstance, mode: GameMode, custom: CustomState): boolean => questEligible(q, probe(q, mode, custom));

/**
 * Where a quest counts, asked of the progress rules themselves (`questEligible`), so a rule change
 * cannot leave a help text wrong. A quest that counts in no game at all (the visit quest) lists nothing.
 */
export function questModeRules(q: QuestInstance): QuestModeRules {
  const states: readonly CustomState[] = ['off', 'low', 'ok', 'blocked'];
  const crossed = QUEST_MODES.filter(mode => !states.some(custom => countsIn(q, mode, custom)));
  if (crossed.length === QUEST_MODES.length) return { crossed: [], custom: 'none' };
  // Custom rules exist in these modes only; a bot quest, for one, can count in just one of them.
  const any = (custom: CustomState): boolean => CUSTOM_MODES.some(mode => countsIn(q, mode, custom));
  const off = any('off'), low = any('low'), ok = any('ok'), blocked = any('blocked');
  const custom = off && low && ok && blocked ? 'any' : off && !ok ? 'crossed' : off && ok && !low && !blocked ? 'mild' : off && ok && !low ? 'min-points' : !off && ok ? 'required' : 'none';
  return { crossed, custom };
}
