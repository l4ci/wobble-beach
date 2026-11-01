import { describe, expect, it } from 'vitest';
import type { CustomRules, GameMode } from '../../../src/config/rules';
import { newMatchState, restartMatch, stepMatch } from '../../../src/sim/match';
import { seededRng } from '../../../src/sim/rng';
import { replayMatch } from '../../../src/sim/replay';
import type { MatchState, PlayerInput } from '../../../src/sim/types';
import { rallyLog } from '../../engines/golden-logs';
import { cfgFrom, loadGolden } from './helpers';

interface Rally {
  config: { mode: GameMode; level: number; setsMode: 1 | 3; turbo: boolean; targetScore: number; custom: CustomRules; MAX_TOUCHES: number; BALL_R: number };
  inputs: [PlayerInput, PlayerInput][];
  snapshots: Snapshot[];
}
type Snapshot = Record<string, unknown> & { frame: number; blobs: Record<string, unknown>[] };

const BLOB_KEYS = ['x', 'y', 'vx', 'vy', 'onGround', 'cd', 'wobV', 'swayV'] as const;

/** Legacy projection, with cosmetics flattened and obsolete sim faces omitted (#2). */
function snap(m: MatchState): Snapshot {
  return {
    frame: m.frame, state: m.phase, score: [...m.score], sets: [...m.sets], touches: [...m.touches], server: m.server,
    hitStop: m.hitStop, timer: m.timer, countdownN: m.countdownN, trailLen: m.trail.length,
    ball: { ...m.ball },
    blobs: m.blobs.map(b => ({ ...Object.fromEntries(BLOB_KEYS.map(k => [k, b[k]])), ...b.cos })),
    stats: JSON.parse(JSON.stringify(m.stats)), maxDeficit: [...m.maxDeficit], playSeconds: m.playSeconds,
  };
}

/** Legacy left landT/atWall undefined (recorded as null) until first written; the port starts them at -1/false. */
function normalize(s: Snapshot): Snapshot {
  return { ...s, blobs: s.blobs.map(({ face: _face, ...b }) => ({ ...b, landT: b.landT ?? -1, atWall: b.atWall ?? false })) };
}

describe('rally-2p golden', () => {
  const g = loadGolden<Rally>('rally-2p.json');
  it('replays 3000 frames of 2p input bit-exactly', () => {
    const c = g.config;
    const cfg = cfgFrom({ mode: '2p', custom: c.custom, turbo: c.turbo, setsMode: c.setsMode, level: c.level, ballR: c.BALL_R, maxTouches: c.MAX_TOUCHES });
    const m = newMatchState([['#ff7a1a', '#ffb066'], ['#2f8cff', '#8ac2ff']], ['Du', 'Bot']);
    // 2p physics consumes no randomness (resetPositions' bot draws do not affect it).
    const rng = seededRng(1);
    restartMatch(m, cfg, rng);
    expect(snap(m)).toEqual(normalize(g.snapshots[0]));
    const in1: PlayerInput = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null };
    const in2: PlayerInput = { ...in1 };
    let k = 1;
    g.inputs.forEach(([a, b], f) => {
      Object.assign(in1, a); Object.assign(in2, b);
      stepMatch(m, cfg, [in1, in2], rng);
      if ((f + 1) % 10 === 0) {
        expect(snap(m), `frame ${f + 1}`).toEqual(normalize(g.snapshots[k]));
        k++;
      }
    });
    expect(k).toBe(g.snapshots.length);
  });
  it('replayMatch reproduces the golden run', () => {
    expect(snap(replayMatch(rallyLog()))).toEqual(normalize(g.snapshots[300]));
    expect(snap(replayMatch(rallyLog(), 1500))).toEqual(normalize(g.snapshots[150]));
  });
});
