import { createFxState } from '../../../src/fx/state';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Device, Profile } from '../../../src/config/types';
import { createAppState } from '../../../src/game/state';
import { twoHumans } from '../../../src/game/session';
import { seededRng } from '../../../src/sim/rng';
import type { UiContext } from '../../../src/ui/context';
import { mountMatchSetup } from '../../../src/ui/screens/match-setup';
import { stubDocument } from './fake-dom';


/** Minimal event/element tree for the setup screen, without a browser or canvas. */
class ElementFake {
  children: ElementFake[] = [];
  parentElement: ElementFake | null = null;
  style: Record<string, string> = {};
  classList = { toggle() {}, add() {}, remove() {} };
  dataset: Record<string, string> = {};
  hidden = false;
  disabled = false;
  title = '';
  textContent = '';
  private listeners = new Map<string, () => void>();
  set innerHTML(_html: string) { this.children = []; }
  addEventListener(name: string, callback: () => void) { this.listeners.set(name, callback); }
  click() { if (!this.disabled) this.listeners.get('click')?.(); }
  appendChild(child: ElementFake) { child.parentElement = this; this.children.push(child); return child; }
  prepend(...children: ElementFake[]) { children.forEach(child => child.parentElement = this); this.children.unshift(...children); }
  append(...children: ElementFake[]) { children.forEach(child => this.appendChild(child)); }
  replaceChildren(...children: ElementFake[]) { this.children = []; this.append(...children); }
  insertAdjacentHTML(_position: string, _html: string) {}
  setAttribute() {}
  after() {}
  querySelectorAll() { return []; }
  querySelector(selector: string) { return selector === '.rl' ? new ElementFake() : null; }
}

function setupDom() {
  const nodes = new Map<string, ElementFake>([["m-title", new ElementFake()]]);
  const root = Object.assign(new ElementFake(), {
    insertAdjacentHTML(_position: string, html: string) {
      for (const [, id] of html.matchAll(/id="([^"]+)"/g)) {
        const node = new ElementFake(), row = new ElementFake(), section = new ElementFake();
        section.appendChild(row); row.appendChild(node); nodes.set(id, node);
      }
    },
  });
  stubDocument({
    getElementById: (id: string) => nodes.get(id),
    createElement: () => new ElementFake(), createTextNode: () => new ElementFake(),
    querySelectorAll: () => [],
  });
  vi.stubGlobal('MutationObserver', class { observe() {} disconnect() {} });
  return { root: root as unknown as HTMLElement, get: (id: string) => nodes.get(id)! };
}

afterEach(() => { vi.unstubAllGlobals(); });


const owner = (): Profile => ({
  id: 'p1', name: 'Anna', color: 'Rot', device: 'arrows', ball: 'ball:logo', ballEquipmentVersion: 2, country: 'DE',
  skin: { id: 'bumps', parts: [] }, inventory: ['bumps', 'ball:logo'],
});

type SetupMode = 'bot' | '2p' | 'bots' | 'tournament';

/** Mounts the screen without drawing it; `applyCoopProfiles` counts its calls. */
function mountRaw(profile: Profile | null, mode: SetupMode, devs: [Device, Device] = ['wasd', 'arrows']) {
  const startMatch = vi.fn(), applyCoopProfiles = vi.fn();
  const dom = setupDom(), app = createAppState({ createFxState, rng: seededRng(1) }), s = app.session;
  s.profile = profile; s.profiles = profile ? [profile] : []; s.coopProf = [null, null]; s.mode = mode; s.devs = devs;
  const ctx = {
    session: s, hasFine: true, hasCoarse: false, hasTilt: true, deviceEnv: () => ({ gamepads: 0 }),
    query: { twoHumans: () => twoHumans(app), menuMode: 'start', tiltDenied: false, profileAt: () => null, inputSelection: () => ['arrows'], botName: (i: number) => `BOT ${i + 1}`, blobColor: () => '#000' },
    actions: { applyCoopProfiles, applyColors() {}, saveSettings() {}, startMatch },
  } as unknown as UiContext;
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
