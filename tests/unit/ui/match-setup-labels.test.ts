import { createFxState } from '../../../src/fx/state';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Profile } from '../../../src/config/types';
import { createAppState } from '../../../src/game/state';
import { twoHumans } from '../../../src/game/session';
import { newProfileStats } from '../../../src/profile/model';
import { seededRng } from '../../../src/sim/rng';
import { configureChips } from '../../../src/ui/components/chips';
import type { UiContext } from '../../../src/ui/context';
import { mountMatchSetup } from '../../../src/ui/screens/match-setup';


/** Minimal event/element tree for the setup screen, without a browser or canvas. */
class ElementFake {
  children: ElementFake[] = [];
  parentElement: ElementFake | null = null;
  style: Record<string, string> = {};
  classList = { toggle() {}, add() {} };
  hidden = false;
  disabled = false;
  title = '';
  textContent = '';
  private listeners = new Map<string, () => void>();
  html = '';
  set innerHTML(html: string) { this.html = html; this.children = []; }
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
  const nodes = new Map<string, ElementFake>();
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
  return { root: root as unknown as HTMLElement, get: (id: string) => nodes.get(id)! };
}

afterEach(() => { configureChips({ afterPick: () => {} }); vi.unstubAllGlobals(); });

describe('Match-Setup: Kopfzeile mit Teilnehmerlabels', () => {
  const header = (purist: boolean): string => {
    const dom = setupDom();
    const app = createAppState({ createFxState, rng: seededRng(7) }), s = app.session;
    const profile: Profile = { id: 'p1', name: 'Anna', color: 'Grün', device: 'arrows', ball: 'ball:logo', ballEquipmentVersion: 2, country: 'AT', skin: { id: 'bumps', parts: [] }, inventory: ['bumps', 'ball:logo'] };
    s.profile = profile; s.profiles = [profile]; s.mode = 'bot'; s.level = 2; s.purist = purist;
    s.stats = { p1: { ...newProfileStats(), xp: 1600 } };
    const ctx = {
      session: s, hasFine: true, hasCoarse: false, hasTilt: false, deviceEnv: () => ({ gamepads: 0 }),
      query: { twoHumans: () => twoHumans(app), menuMode: 'start', tiltDenied: false, profileAt: (i: number) => (i === 0 ? profile : null), profileById: () => null, inputSelection: () => ['wasd'], botName: () => 'Bob', blobColor: (i: number) => s.match.blobs[i].color },
      actions: { applyCoopProfiles() {}, applyColors() {}, saveSettings() {}, startMatch() {} },
    } as unknown as UiContext;
    mountMatchSetup(dom.root, ctx).render();
    return (dom.get('m-vs') as unknown as { html: string }).html;
  };
  it('zeigt Flagge, Name, Level und den Bot mit Schwierigkeit', () => {
    const html = header(false);
    expect(html).toMatch(/data-icon="flag:AT"[^]*Anna \(Lv 5\)/);
    expect(html).toMatch(/data-icon="achievement:robot"[^]*Bob \(Schwer\)/);
    expect(html).not.toMatch(/[\u{1F1E6}-\u{1F1FF}\u{1F916}]/u);
    expect(html).toContain('aria-label="Anna, Land: Österreich, Stufe 5"');
  });
  it('Purist blendet das Level in Text und Sprachlabel aus, die Flagge bleibt', () => {
    const html = header(true);
    expect(html).toMatch(/data-icon="flag:AT"[^]*Anna/);
    expect(html).not.toMatch(/Lv|Stufe/);
  });
});
