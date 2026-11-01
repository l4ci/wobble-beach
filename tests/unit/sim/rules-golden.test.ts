import { describe, expect, it } from 'vitest';
import type { CustomRules, GameMode } from '../../../src/config/rules';
import type { PointWhy, SimEvent } from '../../../src/sim/events';
import { newMatchState } from '../../../src/sim/match';
import { pointFor } from '../../../src/sim/rules';
import type { Side } from '../../../src/sim/types';
import { cfgFrom, loadGolden } from './helpers';

interface RulesCase {
  note: string;
  before: { mode: GameMode; setsMode: 1 | 3; turbo: boolean; targetScore: number; custom: CustomRules; server: Side; touches: [number, number]; sets: [number, number]; score: [number, number] };
  idx: Side; why: PointWhy; greedy: boolean;
  after: { score: number[]; sets: number[]; state: string; server: number; touches: number[]; autoRestart: number; reason: string; winner?: number };
}

/** Host view of `reason`: set by the point event, cleared by setEnd/gameOver (legacy pointFor/gameOver order). */
function hudReason(ev: SimEvent[]): string {
  let reason = '';
  for (const e of ev) {
    if (e.kind === 'point') reason = e.reason;
    else if (e.kind === 'setEnd' || e.kind === 'gameOver') reason = '';
  }
  return reason;
}

describe('rules golden (pointFor)', () => {
  const cases = loadGolden<RulesCase[]>('rules.json');
  it.each(cases.map(c => [c.note, c] as const))('%s', (_note, c) => {
    const b = c.before;
    const cfg = cfgFrom({ mode: b.mode, custom: b.custom, turbo: b.turbo, setsMode: b.setsMode });
    const m = newMatchState([['#ff7a1a', '#ffb066'], ['#2f8cff', '#8ac2ff']], ['Du', 'Bot']);
    m.score = [...b.score]; m.sets = [...b.sets]; m.server = b.server; m.touches = [...b.touches];
    m.phase = 'play'; m.autoRestart = 0;
    const out: SimEvent[] = [];
    pointFor(m, c.idx, cfg, out, c.why, c.greedy);
    const after: Record<string, unknown> = { score: m.score, sets: m.sets, state: m.phase, server: m.server, touches: m.touches, autoRestart: m.autoRestart, reason: hudReason(out) };
    const over = out.find(e => e.kind === 'gameOver');
    if (over) after.winner = over.winner;
    expect(after).toEqual(c.after);
    const point = out.find(e => e.kind === 'point');
    expect(point && point.kind === 'point' && point.reason).toBe(c.why);
    // `ends` on the point event must agree with the setEnd/gameOver event that follows it
    const expectedEnds = out.some(e => e.kind === 'gameOver') ? 'game' : out.some(e => e.kind === 'setEnd') ? 'set' : undefined;
    expect(point && point.kind === 'point' && point.ends).toBe(expectedEnds);
  });
});
