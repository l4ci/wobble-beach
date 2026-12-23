import { afterEach, expect, it, vi } from 'vitest';
import { createSetPurist } from '../../../src/app/screen-actions';
import { createAppState } from '../../../src/game/state';
import { createFxState } from '../../../src/fx/state';
import { seededRng } from '../../../src/sim/rng';
import { chips } from '../../../src/ui/components/chips';
import { dropdown } from '../../../src/ui/components/dropdown';
import { toggleSwitch } from '../../../src/ui/components/toggle-switch';
import { mountMatchSetup } from '../../../src/ui/screens/match-setup';
import { mountTournamentSetup } from '../../../src/ui/screens/tournament-setup';
import { mountSettings } from '../../../src/ui/screens/settings';
import { mountProfile } from '../../../src/ui/screens/profile';
import { mountOnboarding } from '../../../src/ui/screens/onboarding';
import type { Profile } from '../../../src/config/types';
import { stubDocument } from './fake-dom';
import { fakePorts } from './fake-ports';
import type { SettingsPorts } from '../../../src/ui/screens/settings';
import type { MatchSetupPorts } from '../../../src/ui/screens/match-setup';
import type { TournamentSetupPorts } from '../../../src/ui/screens/tournament-setup';
import type { ProfilePorts } from '../../../src/ui/screens/profile';
import type { OnboardingPorts } from '../../../src/ui/screens/onboarding';

/** The one context all five screens under test mount against. */
type AllScreenPorts = SettingsPorts & MatchSetupPorts & TournamentSetupPorts & ProfilePorts & OnboardingPorts;

/** A tree double; writes count observable control replacement, not private render calls. */
class Node {
  children: Node[] = []; parentElement: Node | null = null; writes = 0;
  id = ''; value = ''; textContent = ''; title = ''; hidden = false; disabled = false; isConnected = true;
  scrollTop = 0; scrollLeft = 0; options: Node[] = [];
  style = { setProperty() {}, removeProperty() {} } as Record<string, string> & { setProperty(): void; removeProperty(): void };
  dataset = {}; attrs = new Map<string, string>(); listeners = new Map<string, (() => void)[]>();
  className = ''; classList = { toggle() {}, add() {}, remove() {}, contains: () => false };
  private html = '';
  get innerHTML() { return this.html; }
  set innerHTML(value: string) { this.html = value; this.children = []; this.writes++; }
  setAttribute(k: string, v: string) { this.attrs.set(k, v); }
  getAttribute(k: string) { return this.attrs.get(k) ?? null; }
  removeAttribute(k: string) { this.attrs.delete(k); }
  appendChild(n: Node) { n.parentElement = this; this.children.push(n); return n; }
  append(...nodes: Node[]) { nodes.forEach(n => this.appendChild(n)); }
  prepend(...nodes: Node[]) { nodes.forEach(n => n.parentElement = this); this.children.unshift(...nodes); }
  replaceChildren(...nodes: Node[]) { this.children = []; this.append(...nodes); }
  add(n: Node) { this.options.push(n); }
  addEventListener(event: string, fn: () => void) { this.listeners.set(event, [...this.listeners.get(event) ?? [], fn]); }
  click() { if (!this.disabled) this.listeners.get('click')?.forEach(fn => fn()); }
  insertAdjacentHTML() {}
  after() {}
  focus() {}
  closest() { return null; }
  contains(n: Node): boolean { return this.children.includes(n) || this.children.some(c => c.contains(n)); }
  querySelectorAll(selector: string): Node[] { return selector === 'button' ? this.children : []; }
  querySelector(selector: string): Node | null { return selector === '.rl' || selector === '.x-label' ? new Node() : null; }
}
function fixture() {
  const nodes = new Map<string, Node>();
  const get = (id: string) => {
    if (!nodes.has(id)) { const n = new Node(); n.id = id; const row = new Node(), section = new Node(); section.appendChild(row); row.appendChild(n); nodes.set(id, n); }
    return nodes.get(id)!;
  };
  stubDocument({ getElementById: get, createElement: () => new Node(), createTextNode: () => new Node(), querySelectorAll: () => [], activeElement: null });
  vi.stubGlobal('window', { addEventListener() {} });
  vi.stubGlobal('navigator', {});
  vi.stubGlobal('MutationObserver', class { observe() {} disconnect() {} });
  vi.stubGlobal('Option', class extends Node { constructor(text: string, value: string) { super(); this.textContent = text; this.value = value; } });
  const { session } = createAppState({ createFxState, rng: seededRng(1) });
  session.mode = '2p'; session.devs = ['wasd', 'arrows']; session.coopProf = [null, null]; session.tour.players = [];
  const saveSettings = vi.fn();
  const ctx = fakePorts<AllScreenPorts>({
    session, hasFine: true, hasCoarse: true, hasTilt: false, hasGamepadApi: false,
    deviceEnv: () => ({ gamepads: 0, coarseOnly: false, shortSide: 900 }), padClaim: { fallback: () => null, state: () => ({ needed: false, sides: [null, null] }), claim: () => () => {} },
    query: { features: { progression: false, gimmicks: true }, phase: 'menu', menuMode: 'start', tiltReady: true, tiltDenied: false,
      twoHumans: () => true, profileAt: () => null, profileById: () => null, inputSelection: () => ['touch'], botName: () => 'Bot', blobColor: () => '#000' },
    actions: { saveSettings, applyColors() {}, applyCoopProfiles() {}, requestTilt: async () => false },
    profileActions: {}, router: { show() {}, hide() {} }, home: { to() {}, title() {} },
  });
  return { get, root: new Node() as unknown as HTMLElement, ctx, saveSettings };
}
afterEach(() => { vi.unstubAllGlobals(); });

it.each(['match', 'tournament', 'settings', 'profile', 'onboarding'] as const)('%s owns exactly one settings write and control redraw', name => {
  const f = fixture();
  if (name === 'profile') {
    const p: Profile = { id: 'one', name: 'One', color: 'Orange', country: 'XX', inventory: [], device: 'mouse', ball: 'ball:logo', ballEquipmentVersion: 2, skin: { id: 'bumps', parts: [] } };
    const q = { ...p, id: 'two', name: 'Two' };
    Object.assign(f.ctx.session, { profile: p, profiles: [p, q] });
    f.ctx.profileActions.switchTo = id => { f.ctx.session.profile = id === 'two' ? q : p; };
  }
  const mount = { match: mountMatchSetup, tournament: mountTournamentSetup, settings: mountSettings, profile: mountProfile, onboarding: mountOnboarding }[name];
  const screen = mount(f.root, f.ctx);
  screen.render();
  const [hostId, countId, index] = { match: ['c-dev1', 'm-vs', 0], tournament: ['t-speed', 't-players', 1], settings: ['c-tj', 'c-tj', 1], profile: ['pf-switch', 'pf-switch', 1], onboarding: ['ob-color', 'ob-color', 0] }[name] as [string, string, number];
  const before = f.get(countId).writes;
  f.get(hostId).children[index].click();
  const counts = { saves: f.saveSettings.mock.calls.length, redraws: f.get(countId).writes - before };
  console.info(`${name}: ${JSON.stringify(counts)}`);
  expect(counts).toEqual({ saves: 1, redraws: 1 });
  const selected = { match: f.ctx.session.devs[0], tournament: f.ctx.session.turbo, settings: f.ctx.session.touchJump, profile: f.ctx.session.profile?.id, onboarding: f.get(hostId).children.findIndex((c: { className: string }) => c.className === 'chip on') }[name];
  expect(selected).toBe({ match: 'mouse', tournament: true, settings: 'stick', profile: 'two', onboarding: 0 }[name]);
});

it('keeps picks local when another row or control is mounted and replaced', () => {
  const f = fixture(), picked = vi.fn(), unrelated = vi.fn(), replaced = vi.fn();
  const first = f.get('first'), second = f.get('second'), select = f.get('select'), toggle = f.get('toggle');
  const options = [{ value: 1, label: 'One' }, { value: 2, label: 'Two' }];
  chips(first as unknown as HTMLElement, options, 1, picked);
  chips(second as unknown as HTMLElement, options, 1, unrelated);
  dropdown(select as unknown as HTMLElement, options, 1, unrelated);
  toggleSwitch(toggle as unknown as HTMLElement, false, unrelated);
  chips(second as unknown as HTMLElement, options, 2, replaced);
  first.children[1].click();
  expect(picked).toHaveBeenCalledExactlyOnceWith(2);
  expect(unrelated).not.toHaveBeenCalled();
  expect(replaced).not.toHaveBeenCalled();
  select.children[0].children[1].children[1].click();
  toggle.children[0].click();
  expect(unrelated.mock.calls).toEqual([[2], [true]]);
  expect(picked).toHaveBeenCalledTimes(1);
  expect(replaced).not.toHaveBeenCalled();
});

it('Settings keeps the Purist service save and redraws its controls once', () => {
  const f = fixture();
  f.ctx.actions.setPurist = createSetPurist({ session: f.ctx.session, saveSettings: f.saveSettings, menuPhase: () => true,
    assignMenuSkins() {}, assignSkins() {}, refreshProfileButton() {}, renderMainMenu() {} });
  const screen = mountSettings(f.root, f.ctx);
  screen.render();
  const before = f.get('c-purist').writes;
  f.get('c-purist').children[0].click();
  const counts = { saves: f.saveSettings.mock.calls.length, redraws: f.get('c-purist').writes - before };
  console.info(`settings Purist: ${JSON.stringify(counts)}`);
  expect(f.ctx.session.purist).toBe(true);
  expect(counts).toEqual({ saves: 1, redraws: 1 });
});
