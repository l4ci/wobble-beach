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
  const nodes = new Map<string, ElementFake>([['m-title', new ElementFake()], ['m-pause', new ElementFake()], ['m-sub', new ElementFake()]]);
  let markup = '';
  const root = Object.assign(new ElementFake(), {
    insertAdjacentHTML(_position: string, html: string) {
      markup += html;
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
  return { root: root as unknown as HTMLElement, get: (id: string) => nodes.get(id)!, markup: () => markup };
}

afterEach(() => { configureChips({ afterPick: () => {} }); vi.unstubAllGlobals(); });

function mounted(purist: boolean, menuMode: 'start' | 'pause' = 'start', shown: string[] = []) {
  const dom = setupDom();
  const app = createAppState({ createFxState, rng: seededRng(7) }), s = app.session;
  const profile: Profile = { id: 'p1', name: 'Anna', color: 'Grün', device: 'arrows', ball: 'ball:logo', ballEquipmentVersion: 2, country: 'AT', skin: { id: 'bumps', parts: [] }, inventory: ['bumps', 'ball:logo'] };
  s.profile = profile; s.profiles = [profile]; s.mode = 'bot'; s.level = 2; s.purist = purist;
  s.stats = { p1: { ...newProfileStats(), xp: 1600 } };
  const ctx = {
    session: s, hasFine: true, hasCoarse: false, hasTilt: false, deviceEnv: () => ({ gamepads: 0 }),
    router: { show: (id: string) => { shown.push(id); } },
    query: { phase: menuMode === 'pause' ? 'paused' : 'menu', twoHumans: () => twoHumans(app), menuMode, tiltDenied: false, profileAt: (i: number) => (i === 0 ? profile : null), profileById: () => null, inputSelection: () => ['wasd'], botName: () => 'Bob', blobColor: (i: number) => s.match.blobs[i].color },
    actions: { applyCoopProfiles() {}, applyColors() {}, saveSettings() {}, startMatch() {} },
  } as unknown as UiContext;
  mountMatchSetup(dom.root, ctx).render();
  return dom;
}

describe('Match-Setup: Kopfzeile mit Teilnehmerlabels', () => {
  const header = (purist: boolean): string => (mounted(purist).get('m-vs') as unknown as { html: string }).html;
  it('zeigt Flagge, Name, Level und den Bot mit Schwierigkeit', () => {
    const html = header(false);
    // Two lines per plate (#1441): mark + name, then level or difficulty.
    expect(html).toMatch(/<span class="pname"><span class="inline-icon flag-icon" data-icon="flag:AT">[^]*?<\/span><b>Anna<\/b><\/span><small>Lv 5<\/small>/);
    expect(html).toMatch(/<span class="pname"><span class="inline-icon" data-icon="achievement:robot">[^]*?<\/span><b>Bob<\/b><\/span><small>Schwer<\/small>/);
    expect(html).not.toMatch(/[\u{1F1E6}-\u{1F1FF}\u{1F916}]/u);
    expect(html).toContain('aria-label="Anna, Land: Österreich, Stufe 5"');
  });
  it('Purist blendet das Level in Text und Sprachlabel aus, die Flagge bleibt', () => {
    const html = header(true);
    expect(html).toMatch(/data-icon="flag:AT"[^]*Anna/);
    expect(html).not.toMatch(/Lv|Stufe/);
  });
});

describe('Match-Setup als Board', () => {
  it('schließt über das X der Karte (#m-back.pclose), ohne eigenen Zurück-Button', () => {
    const markup = mounted(false).markup();
    expect(markup).toMatch(/<button id="m-back" class="pclose"/);
    expect(markup).not.toContain('class="back btn"');
  });
  it('zeigt aus der Pause das Schloss neben gesperrten Zeilen und den Hinweis', () => {
    const dom = mounted(false, 'pause');
    expect(dom.get('l-sets')?.html).toContain('class="lockmark"');
    expect(dom.get('l-diff')?.html).toContain('class="lockmark"');
    expect(dom.get('m-locked-hint')?.hidden).toBe(false);
    expect(dom.get('m-locked-hint')?.textContent).toBe('Regeln lassen sich im laufenden Spiel nicht ändern.');
  });
  it('setzt beim Schließen das Band zurück, auch zurück in die Pause', () => {
    for (const mode of ['pause', 'start'] as const) {
      const shown: string[] = [];
      const dom = mounted(false, mode, shown);
      expect(dom.get('m-title').textContent).not.toBe('Wobble Beach');
      dom.get('m-back').click();
      expect(shown).toEqual([mode === 'pause' ? 'm-pause' : 'm-sub']);
      expect(dom.get('m-title').textContent).toBe('Wobble Beach');
    }
  });
  it('zeigt vor dem Spiel weder Schloss noch Hinweis', () => {
    const dom = mounted(false);
    expect(dom.get('l-sets')?.html).not.toContain('lockmark');
    expect(dom.get('m-locked-hint')?.hidden).toBe(true);
  });
});
