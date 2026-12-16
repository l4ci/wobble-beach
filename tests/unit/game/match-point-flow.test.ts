/** #2527 end to end over the real sim: the reason after the point, MATCHPOINT on the tick the serve starts, sim untouched. */
import { describe, expect, it } from 'vitest';
import { handleSimEvents, type EffectSinks } from '../../../src/game/effects-bridge';
import { createHud, syncPendingZoom, tickHud } from '../../../src/game/hud-state';
import { t } from '../../../src/i18n';
import { stepMatch } from '../../../src/sim/match';
import { seededRng } from '../../../src/sim/rng';
import { matchPointSides, pointFor } from '../../../src/sim/rules';
import type { SimEvent } from '../../../src/sim/events';
import { IDLE, config, fresh } from '../sim/modifier-support';

describe('#2527 match point flow', () => {
  it('shows the reason, then MATCHPOINT exactly when the point pause ends, as tickGame orders it', () => {
    const cfg = { ...config(), targetScore: 15, sets: 1, deuce: false, timeLimit: 0 }, rng = seededRng(3), m = fresh();
    m.score = [13, 10];
    const noop = () => {};
    const hud = createHud();
    const sinks: EffectSinks = { hud, faces: [{ kind: 'neutral', framesLeft: 0 }, { kind: 'neutral', framesLeft: 0 }], mode: () => '2p', rand: () => 0,
      nameOf: i => ['A', 'B'][i]!, blobColor: () => '#fff', matchPoint: () => matchPointSides(m, cfg).length > 0,
      hitSound: noop, wallSound: noop, netSound: noop, pointSound: noop, matchEndSound: noop, countdownSound: noop, serveSound: noop,
      buzz: noop, spawnParticles: noop, sandSpray: noop, landNear: noop, onGameOver: noop, onNextSet: noop, onMatchRestarted: noop, onTournamentDue: noop };
    const out: SimEvent[] = [];
    pointFor(m, 0, cfg, out, 'ground');
    handleSimEvents(out, sinks);
    expect(hud.reason).not.toBe('');
    let ticks = 0;
    while (m.phase === 'point') {
      ticks++;
      tickHud(hud);
      const events = stepMatch(m, cfg, [IDLE, IDLE], rng);
      handleSimEvents(events, sinks);
      syncPendingZoom(hud, m.phase, m.timer);
      if (m.phase === 'point') expect(hud.zoomFx?.text ?? null).not.toBe(t('hud.matchPoint'));
    }
    expect(m.phase).toBe('serve');
    expect(ticks).toBe(100);   // the sim's point pause is unchanged
    expect(hud.zoomFx).toMatchObject({ text: t('hud.matchPoint'), t: 0 });
  });
});
