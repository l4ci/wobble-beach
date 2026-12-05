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
  classList = { toggle() {}, add() {}, remove() {} };
  attrs = new Map<string, string>();
  dataset: Record<string, string> = {};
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
  setAttribute(k: string, v: string) { this.attrs.set(k, v); }
  getAttribute(k: string) { return this.attrs.get(k) ?? null; }
  removeAttribute(k: string) { this.attrs.delete(k); }
  descendants(): ElementFake[] { return this.children.flatMap(c => [c, ...c.descendants()]); }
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
  vi.stubGlobal('MutationObserver', class { observe() {} disconnect() {} });
  return { root: root as unknown as HTMLElement, get: (id: string) => nodes.get(id)!, markup: () => markup };
}

afterEach(() => { configureChips({ afterPick: () => {} }); vi.unstubAllGlobals(); });

function mounted(purist: boolean, menuMode: 'start' | 'pause' = 'start', shown: string[] = [], custom = false, serverXp?: number) {
  const dom = setupDom();
  const app = createAppState({ createFxState, rng: seededRng(7) }), s = app.session;
  const profile: Profile = { id: 'p1', name: 'Anna', color: 'Grün', device: 'arrows', ball: 'ball:logo', ballEquipmentVersion: 2, country: 'AT', skin: { id: 'bumps', parts: [] }, inventory: ['bumps', 'ball:logo'] };
  s.profile = profile; s.profiles = [profile]; s.mode = 'bot'; s.level = 2; s.purist = purist; s.custom.on = custom;
  s.stats = { p1: { ...newProfileStats(), xp: 1600 } };
  const ctx = {
    session: s, hasFine: true, hasCoarse: false, hasTilt: false, deviceEnv: () => ({ gamepads: 0 }),
    router: { show: (id: string) => { shown.push(id); } }, home: { to: (id: string) => { shown.push(`home:${id}`); } },
    query: { phase: menuMode === 'pause' ? 'paused' : 'menu', twoHumans: () => twoHumans(app), menuMode, tiltDenied: false, profileAt: (i: number) => (i === 0 ? profile : null), profileById: () => null, inputSelection: () => ['wasd'], botName: () => 'Bob', blobColor: (i: number) => s.match.blobs[i].color },
    actions: { applyCoopProfiles() {}, applyColors() {}, saveSettings() {}, startMatch() {} },
    ...serverXp === undefined ? {} : { economy: { shown: () => ({ gold: 0, xp: serverXp, pending: 0 }) } },
  } as unknown as UiContext;
  mountMatchSetup(dom.root, ctx).render();
  return { ...dom, session: s };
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
  it('zeigt das Level der Server-XP, solange die Wirtschaft live ist (#1983)', () => {
    const html = (mounted(false, 'start', [], false, 99).get('m-vs') as unknown as { html: string }).html;
    expect(html).toMatch(/<b>Anna<\/b><\/span><small>Lv 1<\/small>/);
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
  it('kehrt beim Schließen über den Heimweg zurück, auch in die Pause', () => {
    for (const mode of ['pause', 'start'] as const) {
      const shown: string[] = [];
      const dom = mounted(false, mode, shown);
      expect(dom.get('m-title').textContent).not.toBe('Wobble Beach');
      dom.get('m-back').click();
      expect(shown).toEqual([mode === 'pause' ? 'home:m-pause' : 'home:m-sub']);
    }
  });
  it('zeigt vor dem Spiel weder Schloss noch Hinweis', () => {
    const dom = mounted(false);
    expect(dom.get('l-sets')?.html).not.toContain('lockmark');
    expect(dom.get('m-locked-hint')?.hidden).toBe(true);
  });
});


describe('Custom setup dropdowns (#1204 T4)', () => {
  const ids = ['cu-speed', 'cu-sets', 'cu-points', 'cu-grav', 'cu-ball', 'cu-touch'];
  const combobox = (dom: ReturnType<typeof mounted>, id: string) => dom.get(id).descendants().find(n => n.getAttribute('role') === 'combobox');
  it('uses a labelled combobox for each custom choice with at least three options; keeps binary rules as chips', () => {
    const dom = mounted(false, 'start', [], true);
    for (const id of ids) {
      expect(combobox(dom, id), id).toBeDefined();
      expect(combobox(dom, id)?.getAttribute('aria-labelledby'), id).toContain('l-' + id);
    }
    expect(combobox(dom, 'cu-deuce')).toBeUndefined();
    expect(combobox(dom, 'c-rules')).toBeUndefined();
    expect(dom.get('cu-deuce').children).toHaveLength(2);
    // Standard sets and bot difficulty remain chips, even though they offer three values.
    expect(combobox(dom, 'c-sets')).toBeUndefined();
    expect(combobox(dom, 'c-diff')).toBeUndefined();
  });
  it('commits the chosen points value to the same custom rules and preserves option order', () => {
    const dom = mounted(false, 'start', [], true);
    const options = dom.get('cu-points').descendants().filter(n => n.getAttribute('role') === 'option');
    expect(options.map(n => n.textContent)).toEqual(['bis 5', 'bis 10', 'bis 15', 'bis 21', 'bis 25']);
    options[3].click();
    expect(dom.session.custom.points).toBe(21);
    expect(options[3].getAttribute('aria-selected')).toBe('true');
  });
  it('disables all six custom comboboxes when opened from the pause and retains their lock labels', () => {
    const dom = mounted(false, 'pause', [], true);
    for (const id of ids) {
      expect(combobox(dom, id)?.disabled, id).toBe(true);
      expect(dom.get('l-' + id).html, id).toContain('lockmark');
    }
  });
});
