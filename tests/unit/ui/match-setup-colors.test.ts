import { createFxState } from '../../../src/fx/state';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Profile } from '../../../src/config/types';
import { COLORS } from '../../../src/data/colors';
import { createAppState } from '../../../src/game/state';
import { applyColors, newGame, twoHumans } from '../../../src/game/session';
import { applySettings, collectSettings } from '../../../src/game/settings-store';
import { seededRng } from '../../../src/sim/rng';
import { MemoryRepository } from '../../../src/storage/memory-repository';
import { configureChips } from '../../../src/ui/components/chips';
import type { UiContext } from '../../../src/ui/context';
import { mountMatchSetup } from '../../../src/ui/screens/match-setup';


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
  vi.stubGlobal('document', {
    getElementById: (id: string) => nodes.get(id),
    createElement: () => new ElementFake(), createTextNode: () => new ElementFake(),
    querySelectorAll: () => [],
  });
  vi.stubGlobal('MutationObserver', class { observe() {} disconnect() {} });
  return { root: root as unknown as HTMLElement, get: (id: string) => nodes.get(id)! };
}

afterEach(() => { configureChips({ afterPick: () => {} }); vi.unstubAllGlobals(); });

describe('match setup: saved colors after bot vs bot', () => {
  it.each([
    { withProfile: false, play: false }, { withProfile: false, play: true },
    { withProfile: true, play: false }, { withProfile: true, play: true },
  ])('survives 2p → bots → 2p and reload (profile: $withProfile, game start: $play)', async ({ withProfile, play }) => {
    const dom = setupDom(), rng = seededRng(7);
    const app = createAppState({ createFxState, rng }), s = app.session;
    const repo = new MemoryRepository(() => 'id');
    const audio = { muted: false, volume: 10, uiVolume: 10, musicVolume: 10 };
    const saves: Promise<unknown>[] = [];
    const saveSettings = () => { saves.push(repo.saveSettings(collectSettings(app, audio), [])); };
    const profile: Profile = {
      id: 'p1', name: 'Anna', color: 'Grün', device: 'arrows', ball: 'ball:logo', ballEquipmentVersion: 2, country: 'DE',
      skin: { id: 'bumps', parts: [] }, inventory: ['bumps', 'ball:logo'],
    };
    s.profile = withProfile ? profile : null;
    s.profiles = withProfile ? [profile] : [];
    // An active profile need not occupy either local slot; its color must not mask a reset.
    s.coopProf = [null, null];
    s.mode = '2p'; s.devs = ['wasd', 'arrows'];
    const startMatch = vi.fn(() => {
      expect(newGame(app, { rng, profileOf: () => null })).toBe(true);
      saveSettings();
    });
    const ctx = {
      session: s, hasFine: true, hasCoarse: false, hasTilt: false,
      deviceEnv: () => ({ gamepads: 0 }),
      query: {
        twoHumans: () => twoHumans(app), menuMode: 'start', tiltDenied: false,
        profileAt: () => null, inputSelection: () => ['wasd'],
        botName: (i: number) => `BOT ${i + 1}`, blobColor: (i: number) => s.match.blobs[i].color,
      },
      actions: { applyCoopProfiles() {}, applyColors: (reroll: boolean) => applyColors(app, reroll, rng), saveSettings, startMatch },
    } as unknown as UiContext;
    configureChips({ afterPick: saveSettings });
    const screen = mountMatchSetup(dom.root, ctx);
    screen.render();
    // Choose both colors through the real local-slot chips and their onColor handlers.
    for (const [i, color] of (['Blau', 'Rot'] as const).entries()) {
      const swatches = dom.get('m-slots').children[i].children[1];
      const button = swatches.children.find(child => child.style.background === COLORS[color][0]);
      expect(button).toBeDefined(); button!.click();
    }
    expect([s.playerColor, s.botColorChoice]).toEqual(['Blau', 'Rot']);

    s.mode = 'bots'; screen.render(); saveSettings();
    expect(dom.get('c-col1').parentElement!.style.display).toBe('none');
    expect(dom.get('c-col2').parentElement!.style.display).toBe('none');
    if (play) dom.get('m-play').click();
    expect(startMatch).toHaveBeenCalledTimes(play ? 1 : 0);
    s.mode = '2p'; screen.render(); saveSettings();
    await Promise.all(saves);

    // loadSettings decodes the saved JSON with the production settings codec.
    const reloaded = createAppState({ createFxState, rng: seededRng(7) });
    const loaded = await repo.loadSettings();
    expect(loaded).not.toBeNull();
    applySettings(reloaded, loaded!, audio);
    expect(reloaded.session.mode).toBe('2p');
    expect([reloaded.session.playerColor, reloaded.session.botColorChoice]).toEqual(['Blau', 'Rot']);
  });
});

describe('match setup: color pool of the local rows', () => {
  const chipTitles = (node: ElementFake) => node.children.map(c => (c.title || 'Zufall').replace(/ \(.*\)$/, ''));
  function mount(profile: Profile | null, mode: '2p' | 'bot') {
    const dom = setupDom(), app = createAppState({ createFxState, rng: seededRng(1) }), s = app.session;
    s.profile = profile; s.profiles = profile ? [profile] : []; s.coopProf = [null, null]; s.mode = mode; s.devs = ['wasd', 'arrows'];
    s.playerColor = 'Rot'; s.botColorChoice = 'random';
    const ctx = {
      session: s, hasFine: true, hasCoarse: false, hasTilt: false, deviceEnv: () => ({ gamepads: 0 }),
      query: { twoHumans: () => twoHumans(app), menuMode: 'start', tiltDenied: false, profileAt: () => null, inputSelection: () => ['wasd'], botName: (i: number) => `BOT ${i + 1}`, blobColor: () => '#000' },
      actions: { applyCoopProfiles() {}, applyColors() {}, saveSettings() {}, startMatch() {} },
    } as unknown as UiContext;
    mountMatchSetup(dom.root, ctx).render();
    return dom;
  }
  const owner = (): Profile => ({
    id: 'p1', name: 'Anna', color: 'Rot', device: 'arrows', ball: 'ball:logo', ballEquipmentVersion: 2, country: 'DE',
    skin: { id: 'bumps', parts: [] }, inventory: ['bumps', 'ball:logo', 'color:Gold'],
  });
  it('lists random plus owned colours in catalogue order', () => {
    const dom = mount(owner(), '2p');
    for (const id of ['c-col1', 'c-col2']) expect(chipTitles(dom.get(id))).toEqual(['Zufall', 'Rot', 'Orange', 'Gold', 'Gelb', 'Grün', 'Blau']);
  });
  it('offers only random and the five free colors without a profile', () => {
    const dom = mount(null, '2p');
    expect(chipTitles(dom.get('c-col2'))).toEqual(['Zufall', 'Rot', 'Orange', 'Gelb', 'Grün', 'Blau']);
  });
  it('gives a guest next to a signed-in host the pool of that host (slot 2 and #c-col2)', () => {
    const dom = mount(owner(), '2p');
    const expected = ['Zufall', 'Rot', 'Orange', 'Gold', 'Gelb', 'Grün', 'Blau'];
    expect(chipTitles(dom.get('c-col2'))).toEqual(expected);
    expect(chipTitles(dom.get('m-slots').children[1].children[1])).toEqual(expected);
  });
  it('locks the choice of the other side', () => {
    const dom = mount(owner(), '2p');
    const disabled = dom.get('c-col2').children.filter(c => c.disabled).map(c => c.title.replace(/ \(.*\)$/, ''));
    expect(disabled).toEqual(['Rot']);
  });
});
