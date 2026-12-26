import { createFxState } from '../../../src/fx/state';
import { describe, expect, it, vi } from 'vitest';
import { createAppState } from '../../../src/game/state';
import { newGame, toMainMenu } from '../../../src/game/session';
import { collectSettings } from '../../../src/game/settings-store';
import { defaultSettings } from '../../../src/storage/settings-codec';
import { seededRng } from '../../../src/sim/rng';
import type { PadFallbackFacts } from '../../../src/profile/player-slots';

// #2715: the devices a pad fallback plays for one start never become the saved device choice.
const setup = () => {
  const rng = seededRng(7), app = createAppState({ createFxState, rng });
  app.session.mode = '2p'; app.session.devs[0] = 'gamepad'; app.session.devs[1] = 'gamepad';
  let facts: PadFallbackFacts = { absent: [true, false], free: [] };
  const deps = {
    rng, profileOf: () => null, openMenu: vi.fn(),
    inputEnvironment: () => ({ hasFine: true, hasCoarse: true, hasTilt: false, gamepads: facts.absent[0] ? 1 : 2 }),
    showInputAssignments: vi.fn(), padFallback: () => facts, padFallbackNotice: vi.fn(),
  };
  const { muted, volume, ambienceVolume, uiVolume, musicVolume } = defaultSettings();
  const saved = () => collectSettings(app, { muted, volume, ambienceVolume, uiVolume, musicVolume }).devs;
  return { app, deps, saved, padBack: () => { facts = { absent: [false, false], free: [] }; }, padGone: () => { facts = { absent: [true, false], free: [] }; } };
};

describe('pad fallback and the saved device choice (#2715)', () => {
  it('plays the fallback for the start but saves the chosen pads', () => {
    const { app, deps, saved } = setup();
    expect(newGame(app, deps)).toBe(true);
    expect(app.session.devs).toEqual(['wasd', 'gamepad']);
    expect(deps.padFallbackNotice).toHaveBeenCalledOnce();
    expect(saved()).toEqual(['gamepad', 'gamepad']);
  });
  it('a rematch with the pad back plays the pad and shows no notice', () => {
    const { app, deps, saved, padBack } = setup();
    newGame(app, deps);
    padBack();
    expect(newGame(app, deps)).toBe(true);
    expect(app.session.devs).toEqual(['gamepad', 'gamepad']);
    expect(deps.padFallbackNotice).toHaveBeenCalledOnce();
    expect(saved()).toEqual(['gamepad', 'gamepad']);
  });
  it('each start while the pad is absent plays the fallback and shows the notice', () => {
    const { app, deps, padBack, padGone } = setup();
    newGame(app, deps); newGame(app, deps);
    padBack(); newGame(app, deps); padGone(); newGame(app, deps);
    expect(app.session.devs).toEqual(['wasd', 'gamepad']);
    expect(deps.padFallbackNotice).toHaveBeenCalledTimes(3);
  });
  it('leaving to the menu shows the chosen devices again', () => {
    const { app, deps } = setup();
    newGame(app, deps);
    toMainMenu(app, deps);
    expect(app.session.devs).toEqual(['gamepad', 'gamepad']);
  });
  it('a device picked during the match is saved as the new choice', () => {
    const { app, deps, saved } = setup();
    newGame(app, deps);
    app.session.devs[0] = 'arrows';   // the pause settings write the device of a side directly
    expect(saved()).toEqual(['arrows', 'gamepad']);
  });
});
