import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountSettings, type SettingsBindingsModule, type SettingsPorts } from '../../../src/ui/screens/settings';
import type { SettingsBindingsPorts } from '../../../src/ui/screens/settings-bindings';
import type { LazyPart } from '../../../src/ui/screens/types';
import type { SettingsReturnTarget } from '../../../src/ui/settings-return';
import { DEFAULT_BINDINGS } from '../../../src/config/bindings';
import { fakeDom } from './fake-dom';
import { fakePorts } from './fake-ports';

// The bindings panel sits behind a button (#2589): closed on every opening, ended with its steps when it closes, and it shares the pad capture slot with the side claim.
vi.mock('../../../src/ui/components/chips', () => ({ keepControlFocus: (_scope: unknown, rebuild: () => void) => rebuild(), chips() {} }));
vi.mock('../../../src/ui/components/device-options', () => ({ deviceOptions: () => [] }));
vi.mock('../../../src/ui/components/dropdown', () => ({ dropdown() {} }));
vi.mock('../../../src/ui/components/input-selection', () => ({ inputSelectionChips() {}, deviceSelectionChips() {} }));
vi.mock('../../../src/ui/components/tilt-sensitivity', () => ({ mountTiltSensitivity: () => ({ render() {} }) }));
const tabPicks: ((id: string) => void)[] = [];
vi.mock('../../../src/ui/components/tab-row', () => ({ tabRow: (_el: unknown, _tabs: unknown, _active: string, onSelect: (id: string) => void) => { tabPicks.push(onSelect); } }));
afterEach(() => vi.unstubAllGlobals());

const SCREEN = { kind: 'screen', screen: 'm-online', profileIdentity: null } as unknown as SettingsReturnTarget;
const PAUSE = { kind: 'pause', profileIdentity: null, mode: '2p', matchIdentity: 1, runner: null, roomCode: '' } as unknown as SettingsReturnTarget;

function setup(o: { notSaved?: () => boolean; pads?: number } = {}) {
  const clicks: (() => void)[] = [];
  const d = fakeDom({
    hidden: true,
    extend: id => {
      let html = '';
      return {
        get innerHTML() { return html; }, set innerHTML(v: string) { html = v; },
        ...(id === 'r-pad-claim' ? { querySelector: (sel: string) => sel === '.pad-claim-start' ? { addEventListener: (_e: string, h: () => void) => { clicks.length = 0; clicks.push(h); } } : null } : {}),
      };
    },
    document: { createTextNode: () => document.createElement('span') },
  });
  vi.stubGlobal('MutationObserver', class { observe() {} });
  vi.stubGlobal('navigator', {});
  const owner = { cancel: vi.fn(), render: vi.fn(), notSaved: vi.fn(o.notSaved ?? (() => false)), ports: null as SettingsBindingsPorts | null };
  const module: SettingsBindingsModule = { mountSettingsBindings: ((_host: unknown, ports: SettingsBindingsPorts) => { owner.ports = ports; return owner; }) as SettingsBindingsModule['mountSettingsBindings'] };
  const part: LazyPart<SettingsBindingsModule> = { ready: () => module, use: then => then(module) };
  const stopClaim = vi.fn();
  const claim = vi.fn<SettingsPorts['padClaim']['claim']>(() => stopClaim);
  const session = { bindings: DEFAULT_BINDINGS, tiltSensitivity: 5, touchJump: 'button', fx: {}, profile: null, purist: false, devs: ['wasd', 'arrows'], mode: '2p', tour: { cur: null } } as unknown as SettingsPorts['session'];
  const ctx = fakePorts<SettingsPorts>({
    hasTilt: false, hasCoarse: false, hasFine: true, hasGamepadApi: true, deviceEnv: () => ({ coarseOnly: false, shortSide: 900, gamepads: o.pads ?? 2 }),
    session, query: { features: { gimmicks: true }, tiltReady: true, tiltDenied: false, inputSelection: () => [], twoHumans: () => true,
      matchOverview: { participants: [{ name: 'A' }, { name: 'B' }] }, profileAt: () => null },
    padClaim: { state: () => ({ needed: false, sides: [null, null] }), claim }, bindingPad: { capture: () => () => {}, state: () => ({ connected: true, standard: true }) },
    actions: { saveSettings() {} }, profileActions: {}, router: { show() {} },
  });
  tabPicks.length = 0;
  const settings = mountSettings(d.root, ctx, undefined, part);
  const toggle = () => d.get('settings-bindings-toggle');
  return { d, settings, owner, claim, stopClaim, toggle, click: () => toggle().click(), startClaim: () => clicks[0]!(), pick: (id: string) => tabPicks.at(-1)!(id) };
}

describe('bindings panel behind a button (#2589)', () => {
  it('starts closed: the button says so, the panel is hidden and nothing is mounted', () => {
    const m = setup();
    m.settings.show(SCREEN);
    expect(m.toggle().getAttribute('aria-expanded')).toBe('false');
    expect(m.d.get('settings-bindings').hidden).toBe(true);
    expect(m.owner.ports).toBeNull();
  });

  it('the button opens the panel in place and the same button closes it, ending a step in progress', () => {
    const m = setup();
    m.settings.show(SCREEN);
    m.pick('input');
    m.click();
    expect(m.toggle().getAttribute('aria-expanded')).toBe('true');
    expect(m.d.get('settings-bindings').hidden).toBe(false);
    expect(m.owner.render).toHaveBeenCalled();
    m.owner.cancel.mockClear();
    m.click();
    expect(m.owner.cancel).toHaveBeenCalledTimes(1);
    expect(m.toggle().getAttribute('aria-expanded')).toBe('false');
    expect(m.d.get('settings-bindings').hidden).toBe(true);
  });

  it('the controls control names the panel and the button never moves focus', () => {
    const m = setup();
    m.settings.show(SCREEN);
    const focus = vi.spyOn(m.toggle(), 'focus');
    m.click(); m.click();
    expect(focus).not.toHaveBeenCalled();   // the button stays in the DOM; a redraw never rebuilds it
    expect(m.toggle().id).toBe('settings-bindings-toggle');
  });

  it('a tab change ends the step in progress', () => {
    const m = setup();
    m.settings.show(SCREEN);
    m.pick('input');
    m.click();
    m.owner.cancel.mockClear();
    m.pick('display');
    expect(m.owner.cancel).toHaveBeenCalled();
  });

  it.each([['a screen', SCREEN], ['a paused two-human match, which opens on the Input tab', PAUSE]])('every opening from %s starts closed', (_name, target) => {
    const m = setup();
    m.settings.show(SCREEN);
    m.pick('input');
    m.click();
    expect(m.toggle().getAttribute('aria-expanded')).toBe('true');
    m.owner.cancel.mockClear();
    m.settings.show(target);
    expect(m.toggle().getAttribute('aria-expanded')).toBe('false');
    expect(m.d.get('settings-bindings').hidden).toBe(true);
    expect(m.owner.cancel).toHaveBeenCalled();
  });

  it('leaving Settings closes the panel for the next opening', () => {
    const m = setup();
    m.settings.show(SCREEN);
    m.click();
    m.settings.clear();
    m.settings.render();
    expect(m.toggle().getAttribute('aria-expanded')).toBe('false');
    expect(m.d.get('settings-bindings').hidden).toBe(true);
  });

  it('Not saved shows below the button while the panel is closed and gives way to the panel when it opens', () => {
    const m = setup({ notSaved: () => true });
    m.settings.show(SCREEN);
    m.pick('input');
    m.click();                                   // mounts the owner, which now reports the failed save
    m.click();
    expect(m.d.get('settings-bindings-warn').hidden).toBe(false);
    m.click();
    expect(m.d.get('settings-bindings-warn').hidden).toBe(true);
  });

  it('shows no Not saved line while the save is fine', () => {
    const m = setup();
    m.settings.show(SCREEN);
    m.click(); m.click();
    expect(m.d.get('settings-bindings-warn').hidden).toBe(true);
  });
});

describe('the bindings capture and the pad side claim share one pad slot (#2589)', () => {
  it('a binding capture that starts ends a waiting claim: its stop runs and the row is idle again', () => {
    const m = setup();
    m.settings.show(SCREEN);
    m.pick('input');
    m.click();
    m.startClaim();
    expect(m.d.get('r-pad-claim').dataset.phase).toBe('capture');
    m.owner.ports!.onCapture!();
    expect(m.stopClaim).toHaveBeenCalled();
    expect(m.d.get('r-pad-claim').dataset.phase).toBe('idle');
  });

  it('a binding capture with no claim waiting leaves the claim row alone', () => {
    const m = setup();
    m.settings.show(SCREEN);
    m.pick('input');
    m.click();
    m.owner.ports!.onCapture!();
    expect(m.stopClaim).not.toHaveBeenCalled();
  });

  it('a claim that starts cancels the capture waiting in the open panel', () => {
    const m = setup();
    m.settings.show(SCREEN);
    m.pick('input');
    m.click();
    m.owner.cancel.mockClear();
    m.startClaim();
    expect(m.owner.cancel).toHaveBeenCalledTimes(1);
    expect(m.claim).toHaveBeenCalledTimes(1);
    expect(m.d.get('r-pad-claim').dataset.phase).toBe('capture');
  });
});
