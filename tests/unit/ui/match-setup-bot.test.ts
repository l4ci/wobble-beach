import { createFxState } from '../../../src/fx/state';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Profile } from '../../../src/config/types';
import { createAppState } from '../../../src/game/state';
import { twoHumans } from '../../../src/game/session';
import { seededRng } from '../../../src/sim/rng';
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


const owner = (): Profile => ({
  id: 'p1', name: 'Anna', color: 'Rot', device: 'arrows', ball: 'ball:logo', ballEquipmentVersion: 2, country: 'DE',
  skin: { id: 'bumps', parts: [] }, inventory: ['bumps', 'ball:logo'],
});

function mount(profile: Profile | null, mode: 'bot' | '2p' | 'bots') {
  const dom = setupDom(), app = createAppState({ createFxState, rng: seededRng(1) }), s = app.session;
  s.profile = profile; s.profiles = profile ? [profile] : []; s.coopProf = [null, null]; s.mode = mode; s.devs = ['wasd', 'arrows'];
  const ctx = {
    session: s, hasFine: true, hasCoarse: false, hasTilt: false, deviceEnv: () => ({ gamepads: 0 }),
    query: { twoHumans: () => twoHumans(app), menuMode: 'start', tiltDenied: false, profileAt: () => null, inputSelection: () => ['arrows'], botName: (i: number) => `BOT ${i + 1}`, blobColor: () => '#000' },
    actions: { applyCoopProfiles() {}, applyColors() {}, saveSettings() {}, startMatch() {} },
  } as unknown as UiContext;
  mountMatchSetup(dom.root, ctx).render();
  return { dom, s };
}

describe('Match-Setup vs Bot: keine Eingabe- und Spielerzeile (#545)', () => {
  it.each([{ label: 'mit Profil', profile: owner() }, { label: 'als Gast', profile: null }])('blendet Eingabe und Spieler aus ($label)', ({ profile }) => {
    const { dom } = mount(profile, 'bot');
    expect(dom.get('m-input').style.display).toBe('none');
    expect(dom.get('m-names').style.display).toBe('none');
  });
  it('nimmt Name und Farbe aus dem aktiven Profil', () => {
    const { s } = mount(owner(), 'bot');
    expect([s.playerNames[0], s.playerColor]).toEqual(['Anna', 'Rot']);
  });
  it('lässt andere Modi unverändert (Turnier-Eingabe bleibt sichtbar, 2p zeigt Slots)', () => {
    const { dom } = mount(null, '2p');
    expect(dom.get('m-slots').hidden).toBe(false);
    expect(dom.get('m-input').style.display).toBe('none');
  });
});
