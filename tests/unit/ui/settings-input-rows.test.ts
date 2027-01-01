import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountSettings } from '../../../src/ui/screens/settings';
import { reactionHint } from '../../../src/ui/components/reaction-hint';
import { DEFAULT_BINDINGS, cloneBindings } from '../../../src/config/bindings';
import * as i18n from '../../../src/i18n';
import { fakeDom } from './fake-dom';
import type { InputDevice, Profile } from '../../../src/config/types';
import { fakePorts } from './fake-ports';
import type { SettingsPorts } from '../../../src/ui/screens/settings';
// The binding editor has its own tests (settings-bindings.test.ts) and needs a real DOM.
vi.mock('../../../src/ui/screens/settings-bindings', () => ({ mountSettingsBindings: () => ({ render() {}, cancel() {} }) }));

/** The dropdowns drawn last, by the id of their host. */
interface Drawn { options: { value: string; disabled?: boolean }[]; value: unknown; pick(value: string): void }
const dropdowns = new Map<string, Drawn>();
vi.mock('../../../src/ui/components/dropdown', () => ({ dropdown(host: { id: string }, options: Drawn['options'], value: unknown, pick: Drawn['pick']) { dropdowns.set(host.id, { options, value, pick }); } }));

afterEach(() => { vi.unstubAllGlobals(); });

function dom() {
  const focused: string[] = [];
  const d = fakeDom({
    hidden: true,
    extend: () => {
      const children: unknown[] = [];
      let html = '';
      return {
        children, prepend: (...items: unknown[]) => { children.unshift(...items); }, contains: (child: unknown) => children.includes(child),
        get innerHTML() { return html; }, set innerHTML(value: string) { html = value; children.length = 0; },
        appendChild<T>(child: T) { children.push(child); return child; }, isConnected: true, focus(this: { id: string }) { focused.push(this.id); },
      };
    },
    document: { createTextNode: () => document.createElement('span') },
  });
  vi.stubGlobal('MutationObserver', class { observe() {} });   // Settings ends a capture when it is hidden
  vi.stubGlobal('navigator', {});
  return { ...d, focused };
}

function render(inputs: InputDevice[], caps: { hasTilt: boolean; hasCoarse: boolean }, purist = false) {
  const d = dom();
  const ctx = fakePorts<SettingsPorts>({
    ...caps, hasFine: true, session: { bindings: DEFAULT_BINDINGS, tiltSensitivity: 5, touchJump: 'button' as const, fx: {}, profile: null, purist },
    query: { features: { gimmicks: true }, twoHumans: () => false, tiltReady: true, tiltDenied: false, inputSelection: () => inputs },
    actions: {}, profileActions: {}, router: { show() {} },
  });
  mountSettings(d.root, ctx).render();
  return d;
}

describe('Settings input-dependent rows', () => {
  it.each<[InputDevice[], boolean, boolean]>([
    [['tilt'], true, true], [['mouse'], true, false],
  ])('tilt rows for %j: visible=%s', (inputs, hasTilt, visible) => {
    const d = render(inputs, { hasTilt, hasCoarse: true });
    expect(d.get('settings-tilt').hidden).toBe(!visible);
    expect(d.get('settings-tilt-calibration').hidden).toBe(!visible);
  });

  it('never shows tilt rows without tilt support', () => {
    const d = render(['tilt'], { hasTilt: false, hasCoarse: true });
    expect(d.get('settings-tilt').hidden).toBe(true);
    expect(d.get('settings-tilt-calibration').hidden).toBe(true);
  });

  it.each<[InputDevice[], boolean, string]>([[['touch'], true, ''], [['mouse'], true, 'none'], [['touch'], false, 'none']])(
    'touch jump row for %j (coarse=%s) display=%j', (inputs, hasCoarse, display) => {
      const d = render(inputs, { hasTilt: true, hasCoarse });
      expect(d.get('r-tj').style.display).toBe(display);
    });
});

const lines = (d: ReturnType<typeof dom>, id = 'c-react-hint') => (d.get(id).children as { innerHTML: string }[]).map(c => c.innerHTML);
/** The touch hint shows the opener's drawing (the speech bubble), named like the button, where the 💬 emoji stood (#1107). */
const SPEECH = /^[^<]*<span class="inline-icon" data-icon="achievement:bubble"><svg role="img" aria-label="Reaktion senden" [^]*<\/svg><\/span>[^<]*$/;

describe('Settings reaction hint (#929)', () => {
  const caps = { hasTilt: true, hasCoarse: true };
  it.each<[InputDevice[], RegExp]>([
    [['mouse'], /rechte|Maus/i], [['wasd'], /Q/], [['arrows'], /\./], [['gamepad'], /Y/], [['touch'], SPEECH], [['tilt'], SPEECH],
  ])('%j names its real trigger', (inputs, trigger) => {
    const d = render(inputs, caps);
    expect(d.get('r-react-hint').hidden).toBe(false);
    expect(lines(d)).toHaveLength(1);
    expect(lines(d)[0]).toMatch(trigger);
  });
  it('is hidden in purist mode', () => {
    // The double starts hidden, so first prove the row shows without purist, then flip purist on the same DOM.
    const d = dom();
    const session = { bindings: DEFAULT_BINDINGS, tiltSensitivity: 5, touchJump: 'button' as const, fx: {}, profile: null, purist: false };
    const ctx = fakePorts<SettingsPorts>({
      ...caps, hasFine: true, session,
      query: { features: { gimmicks: true }, twoHumans: () => false, tiltReady: true, tiltDenied: false, inputSelection: () => ['mouse'] },
      actions: {}, profileActions: {}, router: { show() {} },
    });
    const screen = mountSettings(d.root, ctx);
    screen.render();
    expect(d.get('r-react-hint').hidden).toBe(false);
    session.purist = true;
    screen.render();
    expect(d.get('r-react-hint').hidden).toBe(true);
  });
  it('hides and returns when Purist is toggled on the open screen', () => {
    const d = dom();
    const session = { bindings: DEFAULT_BINDINGS, tiltSensitivity: 5, touchJump: 'button' as const, fx: {}, profile: null, purist: false };
    const ctx = fakePorts<SettingsPorts>({
      ...caps, hasFine: true, session,
      query: { features: { gimmicks: true }, twoHumans: () => false, tiltReady: true, tiltDenied: false, inputSelection: () => ['mouse'] },
      actions: { setPurist: (v: boolean) => { session.purist = v; } }, profileActions: {}, router: { show() {} },
    });
    const screen = mountSettings(d.root, ctx);
    screen.render();
    const toggle = () => (d.get('c-purist').children as unknown as { click(): void }[])[0].click();
    expect(d.get('r-react-hint').hidden).toBe(false);
    toggle();
    expect(d.get('r-react-hint').hidden).toBe(true);
    toggle();
    expect(d.get('r-react-hint').hidden).toBe(false);
  });
  it('names the trigger from the bindings: Q, . and Y by default, the rebound key otherwise', () => {
    const key = (device: 'wasd' | 'arrows' | 'gamepad', b = DEFAULT_BINDINGS) => {
      const spy = vi.spyOn(i18n, 't'); reactionHint(device, b);
      const args = spy.mock.calls.at(-1)![1]; spy.mockRestore(); return args;
    };
    expect([key('wasd'), key('arrows'), key('gamepad')]).toEqual([{ key: 'Q' }, { key: '.' }, { key: 'Y' }]);
    const b = cloneBindings(DEFAULT_BINDINGS); b.wasd.trigger = 'KeyE'; b.pad.trigger = 2;
    expect([key('wasd', b), key('gamepad', b)]).toEqual([{ key: 'E' }, { key: 'X' }]);
  });
});

describe('paused participant input rows', () => {
  function paused(mode: '2p' | 'tournament', origin: 'pause' | 'screen' = 'pause') {
    const d = dom();
    const cur = { a: { name: 'Tournament A', device: 'wasd' as const }, b: { name: 'Tournament B', device: 'arrows' as const } };
    const secondProfile = fakePorts<Profile>({ id: 'p2' });
    const setInputs = vi.fn(), saveSettings = vi.fn();
    const ctx = fakePorts<SettingsPorts>({ hasFine: true, hasCoarse: true, hasTilt: true, deviceEnv: () => ({ coarseOnly: false, shortSide: 900, gamepads: 0 }),
      session: { bindings: DEFAULT_BINDINGS, mode, devs: ['wasd', 'arrows'], playerNames: ['Guest A', 'Guest B'], coopProf: [null, 'p2'],
        tour: { cur }, profile: { id: 'unrelated' }, fx: {}, tiltSensitivity: 5 },
      query: { features: { gimmicks: true }, twoHumans: () => true, tiltReady: true, tiltDenied: false, inputSelection: () => ['mouse'],
        matchOverview: { participants: [{ name: mode === '2p' ? 'Guest A' : cur.a.name }, { name: mode === '2p' ? 'Guest B' : cur.b.name }] },
        profileAt: (side: number) => side === 1 ? secondProfile : null },
      actions: { saveSettings }, profileActions: { setInputs },
      router: { show: () => { d.get('m-settings').hidden = false; } },
    });
    const screen = mountSettings(d.root, ctx);
    screen.show({ kind: origin, screen: 'm-step2', mode, profileIdentity: null, matchIdentity: 1, runner: null, roomCode: '' });
    const list = (side: number) => dropdowns.get(`c-settings-dev${side + 1}`)!;
    const option = (side: number, device: string) => list(side).options.find(o => o.value === device);
    return { d, ctx, setInputs, saveSettings, screen, list, option };
  }

  it.each(['2p', 'tournament'] as const)('%s changes only match devices, preserves profile preferences and rejects exclusive duplicates', mode => {
    const f = paused(mode);
    expect(f.d.get('r-settings-device').hidden).toBe(true);
    expect(f.d.get('settings-player-inputs').hidden).toBe(false);
    expect(f.d.get('l-settings-dev2').textContent).toBe(mode === '2p' ? 'Guest B' : 'Tournament B');
    expect(f.list(1).value).toBe('arrows');
    expect(f.option(1, 'wasd')?.disabled).toBe(true);
    f.list(1).pick('wasd');
    expect(f.ctx.session.devs).toEqual(['wasd', 'arrows']);
    f.list(1).pick('mouse');
    expect(f.ctx.session.devs).toEqual(['wasd', 'mouse']);
    expect(f.setInputs).not.toHaveBeenCalled();
    if (mode === 'tournament') expect(f.ctx.session.tour.cur!.b.device).toBe('mouse');
    f.list(0).pick('touch');
    expect(f.ctx.session.devs).toEqual(['touch', 'mouse']);
    expect(f.setInputs).not.toHaveBeenCalled();
    expect(f.saveSettings).toHaveBeenCalledTimes(2);
  });

  // #2439: a tournament match is two people at one device too; the pause settings refuse tilt for either side.
  it('tournament: the pause settings offer no tilt to either side (#2457)', () => {
    const f = paused('tournament');
    for (const side of [0, 1]) expect(f.option(side, 'tilt')).toBeUndefined();
    expect(f.ctx.session.devs).toEqual(['wasd', 'arrows']);
  });
  it('explains the disabled gamepad only while none is connected', () => {
    const f = paused('2p');
    expect(f.d.get('settings-player-pad-hint').hidden).toBe(false);
    Object.assign(f.ctx, { deviceEnv: () => ({ ...f.ctx, gamepads: 1 }) });
    f.screen.render();
    expect(f.d.get('settings-player-pad-hint').hidden).toBe(true);
  });
  it('ignores a pick from a list that outlived its match', () => {
    const f = paused('2p');
    const open = f.list(1);
    f.ctx.session.mode = 'tournament';
    open.pick('mouse');
    expect(f.ctx.session.devs).toEqual(['wasd', 'arrows']);
    expect(f.saveSettings).not.toHaveBeenCalled();
  });
  it('keeps the normal profile chooser outside a paused match', () => {
    const f = paused('2p', 'screen');
    expect(f.d.get('r-settings-device').hidden).toBe(false);
    expect(f.d.get('settings-player-inputs').hidden).toBe(true);
  });
});

describe('boolean settings rows are switches', () => {
  function mount() {
    const d = dom();
    const setPurist = vi.fn(), saveSettings = vi.fn();
    const ctx = fakePorts<SettingsPorts>({
      hasFine: true, hasCoarse: true, hasTilt: false,
      session: { bindings: DEFAULT_BINDINGS, tiltSensitivity: 5, touchJump: 'button' as const, fx: {}, profile: null, purist: false, vibration: true, touchFixed: true, touchAutoHide: false,  },
      query: { features: { gimmicks: true }, twoHumans: () => false, tiltReady: true, tiltDenied: false, inputSelection: () => ['touch'] },
      actions: { setPurist, saveSettings }, profileActions: {}, router: { show() {} },
    });
    mountSettings(d.root, ctx).render();
    return { d, setPurist, saveSettings, session: ctx.session };
  }
  const buttonOf = (d: ReturnType<typeof dom>, id: string) => (d.get(id).children as unknown as { className: string }[]);

  it.each(['c-purist', 'c-sound', 'c-tf', 'c-ta'])('%s holds one .swt and no .chip', id => {
    const d = mount().d;
    expect(buttonOf(d, id).map(b => b.className)).toEqual(['swt']);
  });


  it('toggling Purist calls setPurist with the new value', () => {
    const f = mount();
    (buttonOf(f.d, 'c-purist')[0] as unknown as { click(): void }).click();
    expect(f.setPurist).toHaveBeenCalledWith(true);
  });
});

describe('settings tabs (#1101)', () => {
  const panels = ['s-general', 's-input', 's-display', 's-sound'];
  const shown = (d: ReturnType<typeof dom>) => panels.filter(id => d.get(id).hidden === false);
  const tabs = (d: ReturnType<typeof dom>) => d.get('settings-tabs').children as unknown as { textContent: string; click(): void }[];

  it('draws General, Input, Display, Sound and starts on General', () => {
    const d = render(['mouse'], { hasTilt: false, hasCoarse: false });
    // Five-tab row (#3253): the word stands under its icon.
    expect(tabs(d).map(b => (b as unknown as { children: { textContent: string }[] }).children[1].textContent)).toEqual(['Allgemein', 'Eingabe', 'Anzeige', 'Ton']);
    expect(shown(d)).toEqual(['s-general']);
  });

  it('shows one panel per tab', () => {
    const d = render(['mouse'], { hasTilt: false, hasCoarse: false });
    tabs(d)[1].click();
    expect(shown(d)).toEqual(['s-input']);
    tabs(d)[3].click();
    expect(shown(d)).toEqual(['s-sound']);
    tabs(d)[0].click();
    expect(shown(d)).toEqual(['s-general']);
  });

  it('opens a paused two-human match on the Input tab with the per-player devices', () => {
    const d = dom();
    const ctx = fakePorts<SettingsPorts>({ hasFine: true, hasCoarse: false, hasTilt: false, deviceEnv: () => ({ coarseOnly: false, shortSide: 900, gamepads: 0 }),
      session: { bindings: DEFAULT_BINDINGS, mode: '2p', devs: ['wasd', 'arrows'], playerNames: ['A', 'B'], coopProf: [null, null], tour: { cur: null }, profile: null, fx: {}, tiltSensitivity: 5 },
      query: { features: { gimmicks: true }, twoHumans: () => true, tiltReady: true, tiltDenied: false, inputSelection: () => ['mouse'],
        matchOverview: { participants: [{ name: 'A' }, { name: 'B' }] }, profileAt: () => null },
      actions: {}, profileActions: {}, router: { show() {} } });
    mountSettings(d.root, ctx).show({ kind: 'pause', mode: '2p', profileIdentity: null, matchIdentity: 1, runner: null, roomCode: '' });
    expect(shown(d)).toEqual(['s-input']);
    expect(d.get('settings-player-inputs').hidden).toBe(false);
  });

  it('focuses the selected tab when opened, not the first one', () => {
    const d = dom();
    const ctx = fakePorts<SettingsPorts>({ hasFine: true, hasCoarse: false, hasTilt: false, deviceEnv: () => ({ coarseOnly: false, shortSide: 900, gamepads: 0 }),
      session: { bindings: DEFAULT_BINDINGS, mode: '2p', devs: ['wasd', 'arrows'], playerNames: ['A', 'B'], coopProf: [null, null], tour: { cur: null }, profile: null, fx: {}, tiltSensitivity: 5 },
      query: { features: { gimmicks: true }, twoHumans: () => true, tiltReady: true, tiltDenied: false, inputSelection: () => ['mouse'],
        matchOverview: { participants: [{ name: 'A' }, { name: 'B' }] }, profileAt: () => null },
      actions: {}, profileActions: {}, router: { show() {} } });
    const screen = mountSettings(d.root, ctx);
    screen.show({ kind: 'pause', mode: '2p', profileIdentity: null, matchIdentity: 1, runner: null, roomCode: '' });
    expect(d.focused.at(-1)).toBe('settings-tab-input');
    screen.show({ kind: 'screen', screen: 'm-step1', profileIdentity: null });
    expect(d.focused.at(-1)).toBe('settings-tab-general');
  });

  /** The template's rows per panel, read from the markup the screen inserted. */
  function panelOf(d: ReturnType<typeof dom>, rowId: string): string {
    const markup = d.html();
    for (const m of markup.matchAll(/<div class="sect" id="s-(\w+)"[\s\S]*?(?=<div class="sect" id="s-|<button[^>]*m-settings-back|$)/g)) if (m[0].includes(`id="${rowId}"`)) return m[1];
    return '';
  }

  it.each([
    ['general', ['c-lang', 'c-purist']],
    ['input', ['c-devs', 'r-tj', 'settings-tilt', 'r-vib', 'r-tf', 'r-ta']],
    ['display', ['c-graphics', 'settings-fx', 'c-gimmicks', 'c-fps']],
    ['sound', ['c-sound', 'settings-volume-row', 'settings-ambience-volume-row', 'settings-music-volume-row', 'settings-ui-volume-row', 'c-point-sound']],
  ])('%s panel holds its controls', (panel, rows) => {
    const d = render(['mouse'], { hasTilt: false, hasCoarse: false });
    for (const row of rows) expect(panelOf(d, row), row).toBe(panel);
  });

  it('puts every row into a card (#3074)', () => {
    const markup = render(['mouse'], { hasTilt: false, hasCoarse: false }).html();
    expect(markup.match(/class="row(?=[ "])(?! card-row)[^"]*"/g)).toBeNull();
    expect(markup.match(/class="menu-card"/g)).toHaveLength(6);   // General and Display have two, Input and Sound one each
    expect(markup.indexOf('id="settings-legal"')).toBeGreaterThan(markup.indexOf('id="settings-version"'));   // below the last card (#3260)
    expect(markup.indexOf('id="settings-legal"')).toBeLessThan(markup.indexOf('id="s-input"'));
  });

  it('links each tab to its panel and each panel back to its tab', () => {
    const d = render(['mouse'], { hasTilt: false, hasCoarse: false });
    const markup = d.html();
    for (const [i, id] of ['general', 'input', 'display', 'sound'].entries()) {
      const tab = tabs(d)[i] as unknown as { id: string; getAttribute(k: string): string | null };
      expect(tab.getAttribute('aria-controls')).toBe('s-' + id);
      expect(tab.id).toBe('settings-tab-' + id);
      expect(markup).toContain(`id="s-${id}" role="tabpanel" aria-labelledby="settings-tab-${id}"`);
    }
  });
});


describe('Display grouping (#1625)', () => {
  function mount(purist = false, gimmicks = true, effects: Partial<Record<'clouds' | 'sun' | 'sea' | 'shadows' | 'particles', boolean>> = {}) {
    const d = dom(), saveSettings = vi.fn();
    const fx = { gimmicks, clouds: true, sun: false, sea: true, shadows: false, particles: true, fps: false, screenShake: true, ...effects };
    const session = { bindings: DEFAULT_BINDINGS, tiltSensitivity: 5, fx, profile: null, purist };
    const ctx = fakePorts<SettingsPorts>({ hasFine: true, hasCoarse: false, hasTilt: false, session,
      query: { get features() { return { gimmicks: !session.purist }; }, twoHumans: () => false, tiltReady: true, tiltDenied: false, inputSelection: () => ['mouse'] },
      actions: { saveSettings }, profileActions: {}, router: { show() {} },
    });
    const screen = mountSettings(d.root, ctx); screen.render();
    const buttons = (id: string) => d.get(id).children as { className: string; textContent: string; disabled: boolean; click(): void; getAttribute(k: string): string | null }[];
    return { d, session, fx, screen, buttons, saveSettings };
  }
  const FIVE = ['clouds', 'sun', 'sea', 'shadows', 'particles'] as const;
  const pressed = (f: ReturnType<typeof mount>) => f.buttons('c-graphics').map(b => b.getAttribute('aria-pressed') === 'true');

  it('asks one question about the graphics and keeps the other switches apart', () => {
    const f = mount();
    expect(f.buttons('c-graphics').map(b => b.textContent)).toEqual(['Voll', 'Reduziert', 'Eigene Wahl']);
    const html = f.d.html();
    expect(html).toContain('data-i18n="screens.settings.graphics"');
    const order = ['c-graphics', ...FIVE.map(k => 'c-fx-' + k), 'c-shake', 'c-gimmicks', 'c-fps'].map(id => html.indexOf(`id="${id}"`));
    expect(order).toEqual([...order].sort((x, y) => x - y));
    for (const key of [...FIVE.map(k => 'fx-' + k), 'gimmicks', 'fps', 'shake']) {
      const b = f.buttons('c-' + key)[0];
      expect(b.className).toBe('swt');
      expect(b.getAttribute('role')).toBe('switch');
      expect(b.getAttribute('aria-labelledby')).toBe('l-' + key);
    }
  });
  it('reads a stored mix as the own choice and writes nothing when opened', () => {
    const f = mount(), before = { ...f.fx };
    expect(pressed(f)).toEqual([false, false, true]);
    expect(f.d.get('settings-fx').hidden).toBe(false);
    expect(f.fx).toEqual(before);
    expect(f.saveSettings).not.toHaveBeenCalled();
  });
  it.each([[0, true], [1, false]] as const)('answer %i sets the five effects to %s and nothing else', (index, on) => {
    const f = mount(), before = { ...f.fx };
    f.buttons('c-graphics')[index].click();
    expect(f.fx).toEqual({ ...before, ...Object.fromEntries(FIVE.map(k => [k, on])) });
    expect(f.saveSettings).toHaveBeenCalledTimes(1);
    expect(f.d.get('settings-fx').hidden).toBe(true);
  });
  it('brings the own mix back after Full or Reduced, also after the settings were closed', () => {
    const f = mount(), mix = { ...f.fx };
    for (const index of [0, 1]) {
      f.buttons('c-graphics')[index].click();
      f.screen.show({ kind: 'screen', screen: 'm-step1', profileIdentity: null });
      f.buttons('c-graphics')[2].click();
      expect(f.fx).toEqual(mix);
      expect(f.d.get('settings-fx').hidden).toBe(false);
    }
    expect(f.saveSettings).toHaveBeenCalledTimes(4);
  });
  it('opens the switches without a change where there was never a mix', () => {
    const g = mount(false, true, { sun: true, shadows: true });
    g.buttons('c-graphics')[2].click();
    expect(g.d.get('settings-fx').hidden).toBe(false);
    expect(g.saveSettings).not.toHaveBeenCalled();
  });
  it('lets every switch change only its own flag and save', () => {
    const f = mount();
    const before = { ...f.fx };
    const keys = [...FIVE, 'gimmicks', 'fps', 'screenShake'] as const;
    keys.forEach((key, i) => {
      const previous = { ...f.fx };
      f.buttons('c-' + (i < 5 ? 'fx-' + key : key === 'screenShake' ? 'shake' : key))[0].click();
      expect(f.fx).toEqual({ ...previous, [key]: !previous[key] });
    });
    expect(f.saveSettings).toHaveBeenCalledTimes(8);
    expect(f.fx).toEqual(Object.fromEntries(Object.entries(before).map(([key, value]) => [key, !value])));
  });
  it.each([true, false])('Purist locks off without overwriting stored gimmicks=%s, then restores it', saved => {
    const f = mount(true, saved);
    const b = f.buttons('c-gimmicks')[0];
    expect(b).toBeDefined();
    expect(b.disabled).toBe(true);
    expect(b.getAttribute('aria-checked')).toBe('false');
    b.click();
    expect(f.fx.gimmicks).toBe(saved);
    expect(f.saveSettings).not.toHaveBeenCalled();
    f.session.purist = false; f.screen.render();
    expect(f.buttons('c-gimmicks')[0].disabled).toBe(false);
    expect(f.buttons('c-gimmicks')[0].getAttribute('aria-checked')).toBe(String(saved));
  });
});

it('gives the performance overlay its place under the switch, for the way to the last online match (#2967)', () => {
  const d = dom(), entry = vi.fn();
  const ctx = fakePorts<SettingsPorts>({
    hasTilt: false, hasCoarse: false, hasFine: true, session: { bindings: DEFAULT_BINDINGS, tiltSensitivity: 5, touchJump: 'button' as const, fx: { fps: true }, profile: null, purist: false },
    query: { features: { gimmicks: true }, twoHumans: () => false, tiltReady: true, tiltDenied: false, inputSelection: () => [] },
    actions: {}, profileActions: {}, router: { show() {} }, perf: { entry },
  });
  mountSettings(d.root, ctx).render();
  expect(entry).toHaveBeenCalledTimes(1);
  expect(entry.mock.calls[0]![0].id).toBe('settings-perf');
  expect(d.html(), 'the row has a name (rule 1)').toMatch(/id="settings-perf" hidden>.*?class="rl" data-i18n="perf\.last\.title"/);
});
