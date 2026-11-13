import { createFxState } from '../../../src/fx/state';
import { describe, expect, it } from 'vitest';
import { createAppState } from '../../../src/game/state';
import { seededRng } from '../../../src/sim/rng';
import { effTarget, targetScore } from '../../../src/config/rules';
import { deviceOptions, hasDeviceChoice, profileDeviceOptions } from '../../../src/ui/components/device-options';
import { tourDeviceChoices } from '../../../src/ui/tournament-devices';
import type { SessionQuery, SessionView, UiContext } from '../../../src/ui/context';

/** Echte Session statt Attrappe; nur die Ableitungen, die wiring.ts aus dem Host holt, sind von Hand. */
function fixture(touch = false, tilt = false) {
  const { session } = createAppState({ createFxState, rng: seededRng(1) });
  // Invariante: Session ist dem UI-Typ zuweisbar (bricht der Typcheck, wenn Session und SessionView auseinanderlaufen)
  const view: SessionView = session;
  const query = { twoHumans: () => session.mode === '2p' || session.mode === 'tournament' } as SessionQuery;
  const ctx: Pick<UiContext, 'session' | 'query' | 'hasFine' | 'hasCoarse' | 'hasTilt' | 'deviceEnv'> = { session: view, query, hasFine: true, hasCoarse: touch, hasTilt: tilt,
    deviceEnv: () => ({ coarseOnly: false, shortSide: 800, gamepads: 0 }) };
  return { session, ctx };
}

describe('SessionView über die echte Session', () => {
  it('Schreiben durch die Sicht ändert die Session (live, keine Kopie)', () => {
    const { session, ctx } = fixture();
    ctx.session.mode = '2p';
    ctx.session.devs[1] = 'wasd';
    expect(session.mode).toBe('2p');
    expect(session.devs[1]).toBe('wasd');
  });

  it('Zielpunkte werden aus turbo abgeleitet, nicht mitgeschrieben', () => {
    const { session, ctx } = fixture();
    ctx.session.turbo = true;
    expect(targetScore(session.turbo)).toBe(10);
    expect(effTarget(session)).toBe(10);
    ctx.session.turbo = false;
    expect(effTarget(session)).toBe(15);
    expect('targetScore' in session).toBe(false);
  });

  it('deviceOptions: Screen-Funktion mit echtem Kontext statt 30-Felder-Attrappe', () => {
    const { ctx } = fixture(true);
    const values = () => deviceOptions(ctx as UiContext, 0).map(o => o.value);
    expect(values()).toEqual(['mouse', 'wasd', 'arrows', 'gamepad', 'touch']);
    ctx.session.mode = '2p';
    expect(values()).toEqual(['mouse', 'wasd', 'arrows', 'gamepad', 'touch']);
    expect(deviceOptions(ctx as UiContext, 0).find(o => o.value === 'gamepad')?.disabled).toBe(true);
    expect(deviceOptions(ctx as UiContext, 0).find(o => o.value === 'arrows')?.disabled).toBe(true);
  });

  it('deviceOptions: „Neigung“ nur mit Touch und Sensor, nicht im 2-Spieler-Setup (#132)', () => {
    const noSensor = fixture(true, false).ctx;
    expect(deviceOptions(noSensor as UiContext, 0).map(o => o.value)).not.toContain('tilt');
    const { ctx } = fixture(true, true);
    const values = () => deviceOptions(ctx as UiContext, 0).map(o => o.value);
    expect(values()).toEqual(['mouse', 'wasd', 'arrows', 'gamepad', 'touch', 'tilt']);
    ctx.session.mode = '2p';
    expect(values()).not.toContain('tilt');
  });

  it('Turnier bietet „Neigung“ an, lokaler Coop nicht (#132)', () => {
    const { ctx } = fixture(true, true);
    ctx.session.mode = 'tournament';
    expect(deviceOptions(ctx as UiContext, 0).map(o => o.value)).toContain('tilt');
    expect(tourDeviceChoices(ctx)).toContain('tilt');
    expect(tourDeviceChoices({ hasFine: true, hasCoarse: true, hasTilt: false })).not.toContain('tilt');
  });

  it('Handy (nur grober Zeiger, Sensor): Geräteauswahl sichtbar, mit Touch und Neigung, ohne Desktop-Geräte (#132)', () => {
    const phone = { hasFine: false, hasCoarse: true, hasTilt: true };
    expect(hasDeviceChoice(phone)).toBe(true);
    expect(profileDeviceOptions(phone).map(o => o.value)).toEqual(['gamepad', 'touch', 'tilt']);
    expect(hasDeviceChoice({ ...phone, hasTilt: false })).toBe(false);
    expect(profileDeviceOptions({ hasFine: true, hasCoarse: false, hasTilt: false }).map(o => o.value)).toEqual(['mouse', 'wasd', 'arrows', 'gamepad']);
  });
});
