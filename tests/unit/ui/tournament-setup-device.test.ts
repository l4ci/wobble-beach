import { createFxState } from '../../../src/fx/state';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAppState } from '../../../src/game/state';
import { newPlayerStats } from '../../../src/tournament/model';
import { seededRng } from '../../../src/sim/rng';
import { mountTournamentSetup } from '../../../src/ui/screens/tournament-setup';
import { preferredInputs, type InputPreferences } from '../../../src/profile/input-selection';
import type { UiContext } from '../../../src/ui/context';
import type { Profile } from '../../../src/config/types';
import { stubDocument } from './fake-dom';

/** Mount only needs event targets; profilePlayer's return value is the tournament assignment contract. */
function setup(tiltDenied: boolean, preferences: InputPreferences) {
  const element = () => ({ addEventListener() {}, setAttribute() {}, replaceChildren() {}, querySelectorAll: () => [] });
  stubDocument({ getElementById: element, createElement: element });
  const root = { querySelector: () => null, insertAdjacentHTML() {} } as unknown as HTMLElement;
  const { session } = createAppState({ createFxState, rng: seededRng(1) });
  const capabilities = { hasFine: true, hasCoarse: false, hasTilt: true };
  const ctx = {
    session, ...capabilities,
    query: { tiltDenied, inputSelection: (id: string | null) => preferredInputs(preferences, id, capabilities) },
  } as unknown as UiContext;
  return mountTournamentSetup(root, ctx);
}

const prefs = (choices: InputPreferences['choices']): InputPreferences => ({ version: 1, choices, recovery: {}, deleted: [] });
const player: Profile = {
  id: 'p1', name: 'Anna', color: 'Orange', device: 'arrows', ball: 'ball:logo', ballEquipmentVersion: 2, country: 'DE',
  skin: { id: 'bumps', parts: [] }, inventory: ['bumps', 'ball:logo'],
};
afterEach(() => vi.unstubAllGlobals());

describe('tournament profile input projection', () => {
  it('uses the first local preference instead of the obsolete profile input', () => {
    const selection = prefs({ 'profile:p1': ['mouse', 'wasd', 'gamepad'] });
    const first = setup(false, selection).profilePlayer(player);
    const second = setup(false, selection).profilePlayer({ ...player, id: 'p2' });
    expect(first.device).toBe('mouse');
    expect(second.device).toBe('wasd'); // a profile without a saved choice gets the one-device default
    expect(selection.choices['profile:p1']).toEqual(['mouse', 'wasd', 'gamepad']);
  });
  it('keeps unavailable stored choices for conscious correction', () => {
    expect(setup(false, prefs({ 'profile:p1': ['touch'] })).profilePlayer(player).device).toBe('touch');
  });
  it('retains tilt when permission is allowed', () => {
    expect(setup(false, prefs({ 'profile:p1': ['tilt'] })).profilePlayer(player).device).toBe('tilt');
  });
  it('uses the permission denial fallback without rewriting the preference', () => {
    const selection = prefs({ 'profile:p1': ['tilt'] });
    expect(setup(true, selection).profilePlayer(player).device).toBe('touch');
    expect(selection.choices['profile:p1']).toEqual(['tilt']);
  });
});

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


function renderedSetup() {
  const nodes = new Map<string, ElementFake>();
  const element = (id: string) => { if (!nodes.has(id)) nodes.set(id, new ElementFake()); return nodes.get(id)!; };
  stubDocument({ getElementById: element, createElement: () => new ElementFake(), createTextNode: () => new ElementFake() });
  vi.stubGlobal('MutationObserver', class { observe() {} disconnect() {} });
  let markup = '';
  const root = { querySelector: () => null, insertAdjacentHTML(_at: string, html: string) { markup += html; } } as unknown as HTMLElement;
  const { session } = createAppState({ createFxState, rng: seededRng(1) });
  session.tour.players = [0, 1].map(i => ({ name: `Guest ${i}`, color: i ? 'Blau' : 'Rot', device: 'wasd', profileId: null, stats: newPlayerStats() })) as typeof session.tour.players;
  const shown: string[] = [];
  const ctx = { session, hasFine: true, hasCoarse: false, hasTilt: false, hasGamepadApi: true,
    deviceEnv: () => ({ gamepads: 1 }),
    query: { tiltDenied: false, inputSelection: () => ['wasd'], profileById: () => null },
    actions: { saveSettings() {} }, router: { show(id: string) { shown.push(id); } }, home: { to(id: string) { shown.push(`home:${id}`); } },
  } as unknown as UiContext;
  const handle = mountTournamentSetup(root, ctx); handle.render();
  return { element, markup, shown, session };
}

describe('tournament setup board', () => {
  it('renders concrete devices as comboboxes and leaves two-choice rules on chips', () => {
    const { element } = renderedSetup();
    const devices = element('t-players').descendants().filter(el => el.getAttribute('role') === 'combobox');
    expect(devices).toHaveLength(2);
    expect(devices.map(el => el.getAttribute('aria-label'))).toEqual(['Spieler 1: Eingabe', 'Spieler 2: Eingabe']);
    expect(element('t-sets').descendants().filter(el => el.getAttribute('role') === 'combobox')).toHaveLength(1);
    expect(element('t-speed').children).toHaveLength(2);
    expect(element('t-format').children).toHaveLength(2);
  });
  it('uses the registered back id for its corner X', () => {
    const { markup, element, shown } = renderedSetup();
    expect(markup).toContain('id="t-back" class="pclose"');
    expect(markup).not.toContain('class="back btn"');
    element('t-back').click();
    expect(shown).toEqual(['home:m-sub']);
  });
});
