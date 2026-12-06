import { createFxState } from '../../../src/fx/state';
import { describe, expect, it } from 'vitest';
import { createAppState } from '../../../src/game/state';
import { seededRng } from '../../../src/sim/rng';
import { effTarget, targetScore } from '../../../src/config/rules';
import { deviceOptions, profileDeviceOptions } from '../../../src/ui/components/device-options';
import { tourDeviceChoices } from '../../../src/ui/tournament-devices';
import type { SessionQuery, SessionView, UiContext } from '../../../src/ui/context';

/** Real session instead of a stand-in; only the derivations wiring.ts takes from the host are hand-made. */
function fixture(touch = false, tilt = false) {
  const { session } = createAppState({ createFxState, rng: seededRng(1) });
  // Invariant: Session is assignable to the UI type (the typecheck breaks if Session and SessionView drift apart)
  const view: SessionView = session;
  const query = { twoHumans: () => session.mode === '2p' || session.mode === 'tournament' } as SessionQuery;
  const ctx: Pick<UiContext, 'session' | 'query' | 'hasFine' | 'hasCoarse' | 'hasTilt' | 'deviceEnv'> = { session: view, query, hasFine: true, hasCoarse: touch, hasTilt: tilt,
    deviceEnv: () => ({ coarseOnly: false, shortSide: 800, gamepads: 0 }) };
  return { session, ctx };
}

describe('SessionView over the real session', () => {
  it('writing through the view changes the session (live, no copy)', () => {
    const { session, ctx } = fixture();
    ctx.session.mode = '2p';
    ctx.session.devs[1] = 'wasd';
    expect(session.mode).toBe('2p');
    expect(session.devs[1]).toBe('wasd');
  });

  it('target points are derived from turbo, not written along', () => {
    const { session, ctx } = fixture();
    ctx.session.turbo = true;
    expect(targetScore(session.turbo)).toBe(10);
    expect(effTarget(session)).toBe(10);
    ctx.session.turbo = false;
    expect(effTarget(session)).toBe(15);
    expect('targetScore' in session).toBe(false);
  });

  it('deviceOptions: screen function with a real context instead of a 30-field stand-in', () => {
    const { ctx } = fixture(true);
    const values = () => deviceOptions(ctx as UiContext, 0).map(o => o.value);
    expect(values()).toEqual(['mouse', 'wasd', 'arrows', 'gamepad', 'touch']);
    ctx.session.mode = '2p';
    expect(values()).toEqual(['mouse', 'wasd', 'arrows', 'gamepad', 'touch']);
    expect(deviceOptions(ctx as UiContext, 0).find(o => o.value === 'gamepad')?.disabled).toBe(true);
    expect(deviceOptions(ctx as UiContext, 0).find(o => o.value === 'arrows')?.disabled).toBe(true);
  });

  it('deviceOptions: „Neigung“ only with touch and sensor, not in the 2-player setup (#132)', () => {
    const noSensor = fixture(true, false).ctx;
    expect(deviceOptions(noSensor as UiContext, 0).map(o => o.value)).not.toContain('tilt');
    const { ctx } = fixture(true, true);
    const values = () => deviceOptions(ctx as UiContext, 0).map(o => o.value);
    expect(values()).toEqual(['mouse', 'wasd', 'arrows', 'gamepad', 'touch', 'tilt']);
    ctx.session.mode = '2p';
    expect(values()).not.toContain('tilt');
  });

  it('the tournament offers „Neigung“, local coop does not (#132)', () => {
    const { ctx } = fixture(true, true);
    ctx.session.mode = 'tournament';
    expect(deviceOptions(ctx as UiContext, 0).map(o => o.value)).toContain('tilt');
    expect(tourDeviceChoices(ctx)).toContain('tilt');
    expect(tourDeviceChoices({ hasFine: true, hasCoarse: true, hasTilt: false })).not.toContain('tilt');
  });

  it('phone (coarse pointer only, sensor): device choice visible, with touch and tilt, without desktop devices (#132)', () => {
    const phone = { hasFine: false, hasCoarse: true, hasTilt: true };
    expect(profileDeviceOptions(phone).map(o => o.value)).toEqual(['gamepad', 'touch', 'tilt']);
    expect(profileDeviceOptions({ hasFine: true, hasCoarse: false, hasTilt: false }).map(o => o.value)).toEqual(['mouse', 'wasd', 'arrows', 'gamepad']);
  });
});
