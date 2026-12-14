import { afterEach, expect, it, vi } from 'vitest';

// Real AppState, profile service, match setup and Settings presentation; only the DOM-bound leaves are mocked (as in profile-service.test.ts).
vi.mock('../../../src/ui/components/toast', () => ({ toast: vi.fn() }));
vi.mock('../../../src/ui/screens/profile', () => ({ updateProfileButton: vi.fn() }));
vi.mock('../../../src/ui/device', () => ({ localInputCapabilities: () => ({ hasFine: true, hasCoarse: true, hasTilt: true, hasGamepadApi: true }) }));
vi.mock('../../../src/game/skins', async (orig) => ({ ...(await orig<typeof import('../../../src/game/skins')>()), assignMenuSkins: vi.fn() }));

import { createFxState } from '../../../src/fx/state';
import type { Profile } from '../../../src/config/types';
import type { ScreenId } from '../../../src/config/screens';
import { createAppState } from '../../../src/game/state';
import * as G from '../../../src/game/session';
import { seededRng } from '../../../src/sim/rng';
import { MemoryRepository } from '../../../src/storage/memory-repository';
import { createPersistence } from '../../../src/app/persistence';
import { createProfileService } from '../../../src/app/profile-service';
import { createSettingsUi } from '../../../src/app/settings-ui';
import { newProfileStats } from '../../../src/profile/model';
import { ScreenRouter } from '../../../src/ui/router';
import type { SettingsReturnTarget } from '../../../src/ui/settings-return';
import type { UiContext } from '../../../src/ui/context';
import type { ScreenHandle } from '../../../src/ui/screens/types';
import { mountMatchSetup } from '../../../src/ui/screens/match-setup';
import { economyPortOf } from './support/economy-port';
import { stubDocument } from '../ui/fake-dom';

/** Minimal event/element tree for the setup screen, without a browser or canvas (from match-setup-bot.test.ts). */
class ElementFake {
  children: ElementFake[] = [];
  parentElement: ElementFake | null = null;
  style: Record<string, string> = {};
  classList = { toggle() {}, add() {}, remove() {}, contains: () => false };
  dataset: Record<string, string> = {};
  hidden = false;
  disabled = false;
  title = '';
  textContent = '';
  className = '';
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
  const nodes = new Map<string, ElementFake>([['m-title', new ElementFake()]]);
  const root = Object.assign(new ElementFake(), {
    insertAdjacentHTML(_position: string, html: string) {
      for (const [, id] of html.matchAll(/id="([^"]+)"/g)) {
        const node = new ElementFake(), row = new ElementFake(), section = new ElementFake();
        section.appendChild(row); row.appendChild(node); nodes.set(id, node);
      }
    },
  });
  const doc = stubDocument({
    getElementById: (id: string) => nodes.get(id),
    createElement: () => new ElementFake(), createTextNode: () => new ElementFake(),
    querySelectorAll: () => [],
    body: { classList: { toggle() {} }, style: { setProperty() {} } },
  });
  vi.stubGlobal('MutationObserver', class { observe() {} disconnect() {} });
  return { root: root as unknown as HTMLElement, doc: doc as unknown as Document, get: (id: string) => nodes.get(id)! };
}

afterEach(() => { vi.unstubAllGlobals(); });

const profile = (id: string, name: string, color: Profile['color']): Profile => ({
  id, name, color, device: 'arrows', ball: 'ball:logo', ballEquipmentVersion: 2, country: 'DE',
  skin: { id: 'bumps', parts: [] }, inventory: ['bumps', 'ball:logo'],
});

function fixture() {
  const dom = setupDom();
  const hostRng = seededRng(1);
  const app = createAppState({ createFxState, rng: hostRng }), s = app.session;
  const repo = new MemoryRepository(() => 'id' + Math.random().toString(36).slice(2, 8));
  const applyColors = (reroll: boolean): void => G.applyColors(app, reroll, hostRng);
  const persistence = createPersistence({ app, repo, deviceRepo: repo });
  const { reportSave, saveProfile, saveStatsOf } = persistence;
  const ps = createProfileService({
    host: { app, repo, applyColors, twoHumans: () => G.twoHumans(app) },
    persistence: { reportSave, saveProfile, saveStatsOf },
    quests: { activateQuestProfile() {}, settleQuestMatch() {}, quests: { claim: async () => 0 } },
    economy: economyPortOf({ S: s, persistence: { saveProfile, saveStatsOf } }),
  });

  // Local co-op: A is the active profile, but sits on side 1; side 0 is B.
  const A = profile('pA', 'Anna', 'Rot'), B = profile('pB', 'Ben', 'Blau');
  s.profiles = [A, B]; s.profile = A;
  s.stats[A.id] = newProfileStats(); s.stats[B.id] = newProfileStats();
  s.mode = '2p'; s.match.phase = 'menu'; s.devs = ['wasd', 'arrows'];
  s.coopProf = [B.id, A.id];

  const ctx = {
    session: s, hasFine: true, hasCoarse: false, hasTilt: true, deviceEnv: () => ({ gamepads: 0 }),
    query: {
      twoHumans: () => G.twoHumans(app), menuMode: 'start', phase: 'menu', tiltDenied: false,
      profileAt: (i: number) => ps.profileAt(i), profileById: (id: string) => ps.profileById(id),
      inputSelection: () => ['arrows'], botName: (i: number) => `BOT ${i + 1}`, blobColor: () => '#000',
    },
    actions: { applyCoopProfiles: () => ps.applyCoopProfiles(), applyColors, saveSettings() {}, startMatch() {}, showProfile() {} },
    profileActions: { setInputs() {} },
  } as unknown as UiContext;
  const setup = mountMatchSetup(dom.root, ctx);
  const handles = new Map<ScreenId, ScreenHandle>([['m-step2', setup]]);

  const router = new ScreenRouter();
  for (const id of ['m-step1', 'm-step2', 'm-settings'] as const) router.register({ id, group: 'menu' }, { hidden: true });
  let token: SettingsReturnTarget | null = null;
  const settings = { el: { querySelector: () => null } as unknown as HTMLElement, def: { id: 'm-settings' as const, group: 'menu' as const }, render() {},
    target: () => token, clear: () => { token = null; }, retarget: (v: SettingsReturnTarget) => { token = v; },
    show: (v: SettingsReturnTarget) => { token = v; router.show('m-settings'); } };
  const screen = { el: {} as HTMLElement, def: { id: 'm-sub' as const, group: 'menu' as const }, render() {} };
  const ui = createSettingsUi({ app, router, home: { title() {} }, settings,
    menu: { openMenu() {}, closeMenu() {}, showContainer() {}, menuOpen: () => true },
    menuEl: { classList: { contains: () => false } } as unknown as HTMLElement, menuButton: {} as HTMLElement, mainMenu: screen, onlineStatus: { open() {} },
    screens: handles,
    tournament: { ...screen, host: { hidden: true }, show() {} }, onlinePause: screen,
    controls: { update() {} }, pauseGame() {}, releaseInputs() {},
    doc: dom.doc,
  });
  return { dom, s, ps, A, B, setup, router, ui, target: () => token };
}

it('returning from Settings to local co-op match setup shows the renamed and recoloured active profile on its own side (#2217)', () => {
  const f = fixture();
  // Enter match setup the way the openers do.
  f.router.show('m-step2'); f.setup.prepare(); f.setup.render();
  expect([f.s.playerNames[0], f.s.playerNames[1]]).toEqual(['Ben', 'Anna']);
  expect([f.s.playerColor, f.s.botColorChoice]).toEqual(['Blau', 'Rot']);

  // Settings from the setup toolbar, then the profile editor: rename A and change its colour.
  f.ui.showSettings();
  const origin = f.target();
  expect(origin).toMatchObject({ kind: 'screen', screen: 'm-step2' });
  f.ps.setProfileName('Anja');
  f.ps.setProfileColor('Grün');

  // Back from Settings restores match setup.
  f.ui.returnFromSettings(origin!);
  expect(f.router.visible()).toBe('m-step2');

  expect([f.s.playerNames[0], f.s.playerNames[1]]).toEqual(['Ben', 'Anja']);
  expect(f.s.playerColor).toBe('Blau');      // side 0 is B
  expect(f.s.botColorChoice).toBe('Grün');   // side 1 is A, in its new colour
  // The setup shows the session names in its colour rows.
  expect(f.dom.get('l-col1').textContent).toBe('Ben');
  expect(f.dom.get('l-col2').textContent).toBe('Anja');
});

it('an account change while Settings is open over match setup yields to the home screen instead of restoring the setup (#2217)', () => {
  const f = fixture();
  f.router.show('m-step2'); f.setup.prepare(); f.setup.render();
  f.ui.showSettings();
  const origin = f.target()!;
  // Sign-out: account hydration swaps in the device's own profiles, so the co-op ref to A no longer resolves.
  const guest = profile('pG', 'Gast', 'Gelb');
  f.s.profiles = [guest]; f.s.profile = guest;
  f.ui.returnFromSettings(origin);
  expect(f.router.visible()).toBe('m-step1');
  expect(f.target()).toBeNull();
});
