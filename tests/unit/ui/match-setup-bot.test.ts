import { createFxState } from '../../../src/fx/state';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Device, Profile } from '../../../src/config/types';
import { createAppState } from '../../../src/game/state';
import { twoHumans } from '../../../src/game/session';
import { seededRng } from '../../../src/sim/rng';
import { mountMatchSetup } from '../../../src/ui/screens/match-setup';
import { elementDom } from './fake-dom';
import { fakePorts } from './fake-ports';
import type { MatchSetupPorts } from '../../../src/ui/screens/match-setup';

afterEach(() => { vi.unstubAllGlobals(); });


const owner = (): Profile => ({
  id: 'p1', name: 'Anna', color: 'Rot', device: 'arrows', ball: 'ball:logo', ballEquipmentVersion: 2, country: 'DE',
  skin: { id: 'bumps', parts: [] }, inventory: ['bumps', 'ball:logo'],
});

type SetupMode = 'bot' | '2p' | 'bots' | 'tournament';

/** Mounts the screen without drawing it; `applyCoopProfiles` counts its calls. */
function mountRaw(profile: Profile | null, mode: SetupMode, devs: [Device, Device] = ['wasd', 'arrows']) {
  const startMatch = vi.fn(), applyCoopProfiles = vi.fn();
  const dom = elementDom(), app = createAppState({ createFxState, rng: seededRng(1) }), s = app.session;
  s.profile = profile; s.profiles = profile ? [profile] : []; s.coopProf = [null, null]; s.mode = mode; s.devs = devs;
  const ctx = fakePorts<MatchSetupPorts>({
    session: s, hasFine: true, hasCoarse: false, hasTilt: true, deviceEnv: () => ({ coarseOnly: false, shortSide: 900, gamepads: 0 }), padClaim: { fallback: () => null, state: () => ({ needed: false, sides: [null, null] }), claim: () => () => {} },
    query: { twoHumans: () => twoHumans(app), menuMode: 'start', tiltDenied: false, profileAt: () => null, inputSelection: () => ['arrows'], botName: (i: number) => `BOT ${i + 1}`, blobColor: () => '#000' },
    actions: { applyCoopProfiles, applyColors() {}, saveSettings() {}, startMatch },
  });
  const screen = mountMatchSetup(dom.root, ctx);
  return { dom, s, startMatch, screen, applyCoopProfiles };
}

function mount(profile: Profile | null, mode: SetupMode, devs: [Device, Device] = ['wasd', 'arrows']) {
  const m = mountRaw(profile, mode, devs);
  m.screen.prepare(); m.screen.render();   // the game's entry order
  return m;
}

describe('match setup: drawing is read-only (#2217)', () => {
  const sessionValues = (s: ReturnType<typeof mountRaw>['s']): string => JSON.stringify(s);
  it.each([
    { label: 'vs bot with profile', mode: 'bot' as const, profile: owner() },
    { label: 'vs bot as guest', mode: 'bot' as const, profile: null },
    { label: 'local co-op', mode: '2p' as const, profile: owner() },
    { label: 'bot vs bot', mode: 'bots' as const, profile: null },
  ])('$label: rendering step 2 twice in a row changes no session value', ({ mode, profile }) => {
    const { s, screen, applyCoopProfiles } = mountRaw(profile, mode);
    // Values a prepare step would change: a stale name and colour, a chosen bot colour.
    s.playerNames[0] = 'Zed'; s.playerColor = 'Blau'; s.botColorChoice = 'Gelb';
    const before = sessionValues(s);
    screen.render(); screen.render();
    expect(sessionValues(s)).toBe(before);
    expect(applyCoopProfiles).not.toHaveBeenCalled();
  });
});

describe('match setup: prepare settles the session on entry (#2217)', () => {
  it('vs bot: takes the profile as player one and a random bot colour; twice writes the same values', () => {
    const { s, screen, applyCoopProfiles } = mountRaw(owner(), 'bot');
    s.playerNames[0] = 'Zed'; s.playerColor = 'Blau'; s.botColorChoice = 'Gelb';
    screen.prepare();
    const once = JSON.stringify(s);
    expect([s.playerNames[0], s.playerColor, s.botColorChoice]).toEqual(['Anna', 'Rot', 'random']);
    screen.prepare();
    expect(JSON.stringify(s)).toBe(once);
    expect(applyCoopProfiles).not.toHaveBeenCalled();
  });
  it('local co-op applies the chosen profiles; a bracket match keeps its players', () => {
    const coop = mountRaw(owner(), '2p');
    coop.screen.prepare();
    expect(coop.applyCoopProfiles).toHaveBeenCalledTimes(1);
    const bracket = mountRaw(null, 'tournament');
    bracket.s.tour.cur = { a: { name: 'Ada' }, b: { name: 'Bo' } } as unknown as typeof bracket.s.tour.cur;   // only its presence counts
    bracket.screen.prepare();
    expect(bracket.applyCoopProfiles).not.toHaveBeenCalled();
  });
});

describe('match setup vs bot: no input and player row (#545)', () => {
  it.each([{ label: 'with profile', profile: owner() }, { label: 'as guest', profile: null }])('hides input and players ($label)', ({ profile }) => {
    const { dom } = mount(profile, 'bot');
    expect(dom.get('m-input').style.display).toBe('none');
    expect(dom.get('m-names').style.display).toBe('none');
  });
  it('takes name and colour from the active profile', () => {
    const { s } = mount(owner(), 'bot');
    expect([s.playerNames[0], s.playerColor]).toEqual(['Anna', 'Rot']);
  });
  it('leaves other modes unchanged (tournament input stays visible, 2p shows slots)', () => {
    const { dom } = mount(null, '2p');
    expect(dom.get('m-slots').hidden).toBe(false);
    expect(dom.get('m-input').style.display).toBe('none');
  });
  // #2439: two people share the device in a tournament match too, so tilt on one side blocks the start as in 2p.
  it.each(['2p', 'tournament'] as const)('%s: tilt on one side shows the tilt-local conflict and disables play', mode => {
    const { dom, s } = mount(null, mode, ['tilt', 'arrows']);
    expect(dom.get('m-input-conflict').hidden).toBe(false);
    expect(dom.get('m-play').disabled).toBe(true);
    expect(s.devs).toEqual(['tilt', 'arrows']);
  });
  it.each(['2p', 'tournament'] as const)('%s: Play re-checks the devices it starts with', mode => {
    const { dom, s, startMatch, screen } = mount(null, mode);
    s.devs = ['tilt', 'arrows'];   // changed after the last render, e.g. by another screen
    dom.get('m-play').click();
    expect(startMatch).not.toHaveBeenCalled();
    s.devs = ['wasd', 'arrows']; screen.render();
    dom.get('m-play').click();
    expect(startMatch).toHaveBeenCalledOnce();
  });
  it('vs bot: tilt shows no conflict', () => {
    const { dom } = mount(null, 'bot', ['tilt', 'auto']);
    expect(dom.get('m-input-conflict').hidden).toBe(true);
    expect(dom.get('m-play').disabled).toBe(false);
  });
});

describe('match setup: no control that no state can show (#2238)', () => {
  it('the markup holds no hidden-for-good controls', () => {
    const { dom } = mount(owner(), 'bot');
    for (const id of ['m-main', 'm-resume', 'r-prof2', 'pf-chip2', 'pf-edit2', 'pf-detach1', 'pf-detach2', 'pf-pick1', 'pf-pick2', 'r-name2', 'n-name2', 'n-rnd2']) {
      expect(dom.markup(), id).not.toContain(`id="${id}"`);
    }
    for (const id of ['r-prof1', 'pf-chip1', 'pf-edit1', 'r-name1', 'n-name1', 'n-rnd1', 'm-play']) expect(dom.markup(), id).toContain(`id="${id}"`);
  });
});
