import { describe, expect, it, vi } from 'vitest';
import { createFxState } from '../../../src/fx/state';
import { createAppState } from '../../../src/game/state';
import { ATTRACT_FADE_TICKS, createAttract } from '../../../src/app/attract';
import { seededRng } from '../../../src/sim/rng';
import { IDLE } from '../../../src/sim/input-frame';
import type { EffectSinks } from '../../../src/game/effects-bridge';
import type { ScreenId } from '../../../src/config/screens';
import type { Profile } from '../../../src/config/types';

function fixture(skinPartsReady?: () => boolean) {
  const app = createAppState({ createFxState, rng: seededRng(1) });
  app.session.mode = 'bot';
  let screen: ScreenId | null = 'm-onboard', view: 'start' | 'profile' | 'login' = 'start', serial = 0;
  const generateBot = vi.fn(() => ({ name: `Bot ${++serial}`, skin: { id: 'plain', parts: [] } }));
  const attract = createAttract({
    app, rng: seededRng(3), deps: () => ({ rng: seededRng(9), profileOf: () => null, generateBot }),
    visibleScreen: () => screen, onboardingView: () => view, ...(skinPartsReady ? { skinPartsReady } : {}),
  });
  return { app, attract, generateBot, show: (s: ScreenId | null) => { screen = s; }, view: (v: typeof view) => { view = v; } };
}

describe('attract match lifecycle', () => {
  it('sends its hits, jumps and landings to the same sounds as a match (#2877)', async () => {
    const { tickGame } = await import('../../../src/game/session');
    const { app, attract } = fixture();
    attract.sync();
    const heard = new Set<string>(), hud = app.session.hud, faces = app.session.faces;
    const sinks = new Proxy({ hud, faces, mode: () => app.session.mode, rand: () => 0, blobColor: () => '#fff', nameOf: () => 'Bot' } as Record<string, unknown>, {
      get: (target, key: string) => target[key] ?? (() => { heard.add(key); }),
    }) as unknown as EffectSinks;
    for (let i = 0; i < 1200; i++) tickGame(app, { rng: seededRng(5), controls: () => [IDLE, IDLE], sinks, updateDecor() {} });
    expect([...heard]).toEqual(expect.arrayContaining(['hitSound', 'jumpSound', 'landSound']));
  });
  it('waits for the skin parts its random bot looks may draw (#2091)', () => {
    let ready = false;
    const { app, attract, generateBot } = fixture(() => ready);
    attract.sync(); attract.sync();
    expect(app.session.attract).toBeNull();
    expect(generateBot).not.toHaveBeenCalled();
    ready = true; attract.sync();
    expect(app.session.attract).not.toBeNull();
  });

  it('runs behind the start and login views, fades to the home scene on the profile form, restarts on Back', () => {
    const { app, attract, generateBot, view } = fixture();
    attract.sync();
    expect(app.session.attract).not.toBeNull();
    view('login'); attract.sync();
    expect(generateBot).toHaveBeenCalledTimes(2);   // the login view keeps the same match
    view('profile'); attract.sync();
    expect(app.session.attract).toBeNull();
    expect(app.session.match.phase).toBe('menu');
    expect(attract.veil()).toBe(1);
    for (let i = 0; i < ATTRACT_FADE_TICKS; i++) attract.sync();
    expect(attract.veil()).toBe(0);
    view('start'); attract.sync();
    expect(app.session.attract).not.toBeNull();
    expect(generateBot).toHaveBeenCalledTimes(4);
  });

  it('stops without a fade when the onboarding closes, and never runs with a profile', () => {
    const { app, attract, show } = fixture();
    attract.sync();
    show('m-step1'); app.session.profile = { id: 'p', color: 'Blau', inventory: [] as string[] } as Profile; attract.sync();
    expect(app.session.attract).toBeNull();
    expect(app.session.mode).toBe('bot');
    expect(attract.veil()).toBe(0);
    show('m-onboard'); attract.sync();
    expect(app.session.attract).toBeNull();
  });

  it('leave() ends it at once on a screen change, so a pick made before the next tick survives; it never starts one', () => {
    const { app, attract, show } = fixture();
    attract.leave();
    expect(app.session.attract).toBeNull();   // leave() does not start the match on the onboarding
    attract.sync();
    show('m-step1'); app.session.profile = { id: 'p', color: 'Blau', inventory: [] as string[] } as Profile;
    attract.leave();
    expect(app.session.attract).toBeNull();
    expect(app.session.match.phase).toBe('menu');
    app.session.mode = 'tournament';   // a mode picked on the next screen, before any tick
    attract.sync();
    expect(app.session.mode).toBe('tournament');
    expect(attract.veil()).toBe(0);
  });
});
