/** #2527, #2685 end to end over the real sim: the reason after the point, then MATCHPOINT, both gone before the ball is live. */
import { describe, expect, it } from 'vitest';
import { handleSimEvents, type EffectSinks } from '../../../src/game/effects-bridge';
import { createHud, syncPendingZoom, tickHud, type HudState } from '../../../src/game/hud-state';
import { t } from '../../../src/i18n';
import { stepMatch } from '../../../src/sim/match';
import { seededRng } from '../../../src/sim/rng';
import { matchPointSides, pointFor } from '../../../src/sim/rules';
import type { SimEvent } from '../../../src/sim/events';
import type { MatchConfig, MatchState, Side } from '../../../src/sim/types';
import { IDLE, config, fresh } from '../sim/modifier-support';

const cfgTo = (targetScore: number): MatchConfig => ({ ...config(), targetScore, sets: 1, deuce: false, timeLimit: 0 });
const noop = () => {};
/** MATCHPOINT reactions of the crowd, in the order of the ticks. */
let reactions = 0;
const sinksFor = (hud: HudState, m: MatchState, cfg: MatchConfig): EffectSinks => ({
  matchPointSound: () => { reactions++; },
  hud, faces: [{ kind: 'neutral', framesLeft: 0 }, { kind: 'neutral', framesLeft: 0 }], mode: () => '2p', rand: () => 0, lost: () => false,
  nameOf: i => ['A', 'B'][i]!, blobColor: () => '#fff', matchPoint: () => matchPointSides(m, cfg).length > 0,
  hitSound: noop, wallSound: noop, netSound: noop, jumpSound: noop, landSound: noop, sandSound: noop, pointSound: noop, matchEndSound: noop, countdownSound: noop, serveSound: noop,
  buzz: noop, spawnParticles: noop, sandSpray: noop, landNear: noop, onGameOver: noop, onNextSet: noop, onMatchRestarted: noop, onTournamentDue: noop,
});
interface Seen { phase: string; reactions: number; matchPoint: boolean; reason: boolean; zoom: boolean }
/** Runs the match up to the first live tick, `steps` sim ticks per HUD tick, in the order of `tickGame`. */
function untilLive(m: MatchState, cfg: MatchConfig, hud: HudState, sinks: EffectSinks, steps = 1): Seen[] {
  const rng = seededRng(3), seen: Seen[] = [];
  reactions = 0;
  for (let guard = 0; guard < 400; guard++) {
    if (tickHud(hud)) sinks.matchPointSound?.();
    for (let i = 0; i < steps; i++) handleSimEvents(stepMatch(m, cfg, [IDLE, IDLE], rng), sinks);
    syncPendingZoom(hud, m.phase, m.timer);
    seen.push({ phase: m.phase, reactions, matchPoint: hud.zoomFx?.text === t('hud.matchPoint'), reason: hud.reasonTimer > 0, zoom: !!hud.zoomFx });
    if (m.phase === 'play') return seen;
  }
  throw new Error('the ball never went live');
}
function afterPoint(winner: Side, steps = 1): Seen[] {
  const cfg = cfgTo(15), m = fresh(), hud = createHud(), sinks = sinksFor(hud, m, cfg), out: SimEvent[] = [];
  m.score = winner === 0 ? [13, 10] : [10, 13];
  pointFor(m, winner, cfg, out, 'ground');
  handleSimEvents(out, sinks);
  expect(hud.reason).not.toBe(''); expect(hud.reasonTimer).toBeGreaterThan(0);
  return untilLive(m, cfg, hud, sinks, steps);
}

describe('match point flow', () => {
  it.each([0, 1] as const)('side %i: the reason, then MATCHPOINT, all inside the unchanged point pause', winner => {
    const seen = afterPoint(winner), pause = seen.filter(s => s.phase === 'point');
    expect(pause).toHaveLength(99);   // the 100th tick starts the serve: the sim's point pause is unchanged
    expect(seen.filter(s => s.matchPoint).length, 'ticks with MATCHPOINT').toBe(50);
    expect(pause.filter(s => s.reason).length, 'ticks with the reason').toBe(49);
    expect(seen.filter(s => s.matchPoint && s.reason), 'never together').toEqual([]);
    expect(seen.filter(s => s.phase !== 'point' && (s.zoom || s.reason)), 'court free from the serve on').toEqual([]);
  });
  it('the crowd reacts once, in the tick that shows MATCHPOINT (#2878)', () => {
    for (const steps of [1, 2, 3, 7]) {
      const seen = afterPoint(0, steps);
      expect(seen.map(s => s.reactions), `${steps} steps`).toEqual(seen.map((_, i) => (i >= seen.findIndex(s => s.matchPoint) ? 1 : 0)));
    }
    const cfg = cfgTo(1), m = fresh(), hud = createHud();
    m.phase = 'countdown'; m.timer = 0; m.countdownN = 1;
    const golden = untilLive(m, cfg, hud, sinksFor(hud, m, cfg));
    expect(golden.map(s => s.reactions)).toEqual(golden.map((_, i) => (i >= golden.findIndex(s => s.matchPoint) ? 1 : 0)));
  });
  it('catch-up ticks of the sim neither join the two texts nor carry MATCHPOINT into the rally', () => {
    for (const steps of [2, 3, 7]) {
      const seen = afterPoint(0, steps);
      expect(seen.some(s => s.matchPoint), `${steps} steps`).toBe(true);
      expect(seen.filter(s => s.matchPoint && (s.reason || s.phase === 'play')), `${steps} steps`).toEqual([]);
    }
  });
  it('golden point: MATCHPOINT in place of the serve text is gone when the first ball is live', () => {
    const cfg = cfgTo(1), m = fresh(), hud = createHud(), sinks = sinksFor(hud, m, cfg);
    m.phase = 'countdown'; m.timer = 0; m.countdownN = 1;
    const seen = untilLive(m, cfg, hud, sinks);
    expect(seen.filter(s => s.matchPoint).length).toBe(45);
    expect(seen.at(-1)).toMatchObject({ phase: 'play', matchPoint: false, zoom: false });
  });
  it('a touch that ends the serve early takes MATCHPOINT away at once', () => {
    const cfg = cfgTo(1), m = fresh(), hud = createHud(), sinks = sinksFor(hud, m, cfg);
    m.phase = 'serve'; m.timer = 45;
    handleSimEvents([{ kind: 'serveStart' }], sinks); syncPendingZoom(hud, 'serve', 45);
    expect(hud.zoomFx?.text).toBe(t('hud.matchPoint'));
    tickHud(hud); syncPendingZoom(hud, 'play', 44);
    expect(hud.zoomFx).toBeNull();
  });
});
