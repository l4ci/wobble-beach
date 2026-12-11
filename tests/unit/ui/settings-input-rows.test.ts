import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountSettings } from '../../../src/ui/screens/settings';
import { configureChips } from '../../../src/ui/components/chips';
import type { UiContext } from '../../../src/ui/context';
import { reactionHint } from '../../../src/ui/components/reaction-hint';
import { DEFAULT_BINDINGS, cloneBindings } from '../../../src/config/bindings';
import * as i18n from '../../../src/i18n';
// The binding editor has its own tests (settings-bindings.test.ts) and needs a real DOM.
vi.mock('../../../src/ui/screens/settings-bindings', () => ({ mountSettingsBindings: () => ({ render() {}, cancel() {} }) }));

vi.mock('../../../src/ui/components/dropdown', () => ({ dropdown() {} }));

afterEach(() => { vi.unstubAllGlobals(); configureChips({ afterPick: () => {} }); });

function dom() {
  const focused: string[] = [], inserted: string[] = [];
  const nodes = new Map<string, Record<string, unknown>>();
  function node(): Record<string, unknown> {
    const children: Record<string, unknown>[] = [];
    const listeners = new Map<string, () => void>();
    let html = '';
    const attrs = new Map<string, string>();
    const self: Record<string, unknown> = {
      children, prepend: (...items: Record<string, unknown>[]) => children.unshift(...items), click: () => listeners.get('click')?.(), contains: (child: Record<string, unknown>) => children.includes(child),
      hidden: true, disabled: false, textContent: '', style: { setProperty() {} }, className: '', id: '',
      get innerHTML() { return html; }, set innerHTML(value: string) { html = value; children.length = 0; },
      addEventListener: (event: string, fn: () => void) => listeners.set(event, fn),
      setAttribute: (k: string, v: string) => attrs.set(k, v), getAttribute: (k: string) => attrs.get(k) ?? null, append() {}, appendChild: (child: Record<string, unknown>) => children.push(child), replaceChildren() {},
      querySelectorAll: () => [], querySelector: (s: string) => get(s.slice(1)),
      insertAdjacentHTML(_p: string, markup: string) { inserted.push(markup); for (const m of markup.matchAll(/id="([^"]+)"/g)) get(m[1]); },
      isConnected: true, closest: () => null, classList: { toggle() {}, add() {}, remove() {} }, focus() { focused.push(self.id as string); },
    };
    return self;
  }
  function get(id: string) { if (!nodes.has(id)) { const n = node(); n.id = id; nodes.set(id, n); } return nodes.get(id)!; }
  vi.stubGlobal('document', { getElementById: get, createElement: node, createTextNode: () => node(), activeElement: null });
  vi.stubGlobal('MutationObserver', class { observe() {} });   // Settings ends a capture when it is hidden
  vi.stubGlobal('navigator', {});
  return { get, focused, html: inserted, root: node() as unknown as HTMLElement };
}

function render(inputs: string[], caps: { hasTilt: boolean; hasCoarse: boolean }, purist = false) {
  const d = dom();
  const ctx = {
    ...caps, hasFine: true, session: { bindings: DEFAULT_BINDINGS, tiltSensitivity: 5, touchJump: 'button', fx: {}, profile: null, purist },
    query: { features: { gimmicks: true }, tiltReady: true, tiltDenied: false, inputSelection: () => inputs },
    actions: {}, profileActions: {}, router: { show() {} },
  } as unknown as UiContext;
  mountSettings(d.root, ctx).render();
  return d;
}

describe('Settings input-dependent rows', () => {
  it.each([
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

  it.each([[['touch'], true, ''], [['mouse'], true, 'none'], [['touch'], false, 'none']])(
    'touch jump row for %j (coarse=%s) display=%j', (inputs, hasCoarse, display) => {
      const d = render(inputs, { hasTilt: true, hasCoarse });
      expect((d.get('r-tj').style as { display: string }).display).toBe(display);
    });
});

const lines = (d: ReturnType<typeof dom>, id = 'c-react-hint') => (d.get(id).children as { innerHTML: string }[]).map(c => c.innerHTML);
/** The touch hint shows the opener's drawing (the speech bubble), named like the button, where the 💬 emoji stood (#1107). */
const SPEECH = /^[^<]*<span class="inline-icon" data-icon="achievement:bubble"><svg role="img" aria-label="Reaktion senden" [^]*<\/svg><\/span>[^<]*$/;

describe('Settings reaction hint (#929)', () => {
  const caps = { hasTilt: true, hasCoarse: true };
  it.each([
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
    const session = { bindings: DEFAULT_BINDINGS, tiltSensitivity: 5, touchJump: 'button', fx: {}, profile: null, purist: false };
    const ctx = {
      ...caps, hasFine: true, session,
      query: { features: { gimmicks: true }, tiltReady: true, tiltDenied: false, inputSelection: () => ['mouse'] },
      actions: {}, profileActions: {}, router: { show() {} },
    } as unknown as UiContext;
    const screen = mountSettings(d.root, ctx);
    screen.render();
    expect(d.get('r-react-hint').hidden).toBe(false);
    session.purist = true;
    screen.render();
    expect(d.get('r-react-hint').hidden).toBe(true);
  });
  it('hides and returns when Purist is toggled on the open screen', () => {
    const d = dom();
    const session = { bindings: DEFAULT_BINDINGS, tiltSensitivity: 5, touchJump: 'button', fx: {}, profile: null, purist: false };
    const ctx = {
      ...caps, hasFine: true, session,
      query: { features: { gimmicks: true }, tiltReady: true, tiltDenied: false, inputSelection: () => ['mouse'] },
      actions: { setPurist: (v: boolean) => { session.purist = v; } }, profileActions: {}, router: { show() {} },
    } as unknown as UiContext;
    const screen = mountSettings(d.root, ctx);
    // The app wires afterPick to redraw the screen that owns the switch (app/menu.ts, redrawAfterChipPick).
    configureChips({ afterPick: () => screen.render() });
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
    const cur = { a: { name: 'Tournament A', device: 'wasd' }, b: { name: 'Tournament B', device: 'arrows' } };
    const secondProfile = { id: 'p2' };
    const setInputs = vi.fn(), saveSettings = vi.fn();
    const ctx = { hasFine: true, hasCoarse: true, hasTilt: true, deviceEnv: () => ({ gamepads: 0 }),
      session: { bindings: DEFAULT_BINDINGS, mode, devs: ['wasd', 'arrows'], playerNames: ['Guest A', 'Guest B'], coopProf: [null, 'p2'],
        tour: { cur }, profile: { id: 'unrelated' }, fx: {}, tiltSensitivity: 5 },
      query: { features: { gimmicks: true }, twoHumans: () => true, tiltReady: true, tiltDenied: false, inputSelection: () => ['mouse'],
        matchOverview: { participants: [{ name: mode === '2p' ? 'Guest A' : cur.a.name }, { name: mode === '2p' ? 'Guest B' : cur.b.name }] },
        profileAt: (side: number) => side === 1 ? secondProfile : null },
      actions: { saveSettings }, profileActions: { setInputs },
      router: { show: () => { d.get('m-settings').hidden = false; } },
    } as unknown as UiContext;
    const screen = mountSettings(d.root, ctx);
    screen.show({ kind: origin, screen: 'm-step2', mode, profileIdentity: null, matchIdentity: 1, runner: null, roomCode: '' });
    const buttons = (side: number) => d.get(`c-settings-dev${side + 1}`).children as { textContent: string; disabled: boolean; click(): void }[];
    const button = (side: number, label: string) => buttons(side).find(b => b.textContent.includes(label))!;
    return { d, ctx, setInputs, saveSettings, screen, button };
  }

  it.each(['2p', 'tournament'] as const)('%s changes only match devices, preserves profile preferences and rejects exclusive duplicates', mode => {
    const f = paused(mode);
    expect(f.d.get('r-settings-device').hidden).toBe(true);
    expect(f.d.get('settings-player-inputs').hidden).toBe(false);
    expect(f.d.get('l-settings-dev2').textContent).toBe(mode === '2p' ? 'Guest B' : 'Tournament B');
    expect(f.button(1, 'WASD').disabled).toBe(true);
    f.button(1, 'WASD').click();
    expect(f.ctx.session.devs).toEqual(['wasd', 'arrows']);
    f.button(1, 'Maus').click();
    expect(f.ctx.session.devs).toEqual(['wasd', 'mouse']);
    expect(f.setInputs).not.toHaveBeenCalled();
    if (mode === 'tournament') expect(f.ctx.session.tour.cur!.b.device).toBe('mouse');
    f.button(0, 'Touch').click();
    expect(f.ctx.session.devs).toEqual(['touch', 'mouse']);
    expect(f.setInputs).not.toHaveBeenCalled();
    expect(f.saveSettings).toHaveBeenCalledTimes(2);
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
    const ctx = {
      hasFine: true, hasCoarse: true, hasTilt: false,
      session: { bindings: DEFAULT_BINDINGS, tiltSensitivity: 5, touchJump: 'button', fx: {}, profile: null, purist: false, vibration: true, touchFixed: true, touchAutoHide: false, showOwnedInShop: false },
      query: { features: { gimmicks: true }, tiltReady: true, tiltDenied: false, inputSelection: () => ['touch'] },
      actions: { setPurist, saveSettings }, profileActions: {}, router: { show() {} },
    } as unknown as UiContext;
    mountSettings(d.root, ctx).render();
    return { d, setPurist, saveSettings, session: ctx.session };
  }
  const buttonOf = (d: ReturnType<typeof dom>, id: string) => (d.get(id).children as unknown as { className: string }[]);

  it.each(['c-purist', 'c-show-owned', 'c-sound', 'c-tf', 'c-ta'])('%s holds one .swt and no .chip', id => {
    const d = mount().d;
    expect(buttonOf(d, id).map(b => b.className)).toEqual(['swt']);
  });

  it('toggling "Show owned items in the shop" sets the setting and saves (#1967)', () => {
    const f = mount();
    (buttonOf(f.d, 'c-show-owned')[0] as unknown as { click(): void }).click();
    expect(f.session.showOwnedInShop).toBe(true);
    expect(f.saveSettings).toHaveBeenCalled();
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
    expect(tabs(d).map(b => b.textContent)).toEqual(['Allgemein', 'Eingabe', 'Anzeige', 'Ton']);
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
    const ctx = { hasFine: true, hasCoarse: false, hasTilt: false, deviceEnv: () => ({ gamepads: 0 }),
      session: { bindings: DEFAULT_BINDINGS, mode: '2p', devs: ['wasd', 'arrows'], playerNames: ['A', 'B'], coopProf: [null, null], tour: { cur: null }, profile: null, fx: {}, tiltSensitivity: 5 },
      query: { features: { gimmicks: true }, twoHumans: () => true, tiltReady: true, tiltDenied: false, inputSelection: () => ['mouse'],
        matchOverview: { participants: [{ name: 'A' }, { name: 'B' }] }, profileAt: () => null },
      actions: {}, profileActions: {}, router: { show() {} } } as unknown as UiContext;
    mountSettings(d.root, ctx).show({ kind: 'pause', mode: '2p', profileIdentity: null, matchIdentity: 1, runner: null, roomCode: '' });
    expect(shown(d)).toEqual(['s-input']);
    expect(d.get('settings-player-inputs').hidden).toBe(false);
  });

  it('focuses the selected tab when opened, not the first one', () => {
    const d = dom();
    const ctx = { hasFine: true, hasCoarse: false, hasTilt: false, deviceEnv: () => ({ gamepads: 0 }),
      session: { bindings: DEFAULT_BINDINGS, mode: '2p', devs: ['wasd', 'arrows'], playerNames: ['A', 'B'], coopProf: [null, null], tour: { cur: null }, profile: null, fx: {}, tiltSensitivity: 5 },
      query: { features: { gimmicks: true }, twoHumans: () => true, tiltReady: true, tiltDenied: false, inputSelection: () => ['mouse'],
        matchOverview: { participants: [{ name: 'A' }, { name: 'B' }] }, profileAt: () => null },
      actions: {}, profileActions: {}, router: { show() {} } } as unknown as UiContext;
    const screen = mountSettings(d.root, ctx);
    screen.show({ kind: 'pause', mode: '2p', profileIdentity: null, matchIdentity: 1, runner: null, roomCode: '' });
    expect(d.focused.at(-1)).toBe('settings-tab-input');
    screen.show({ kind: 'screen', screen: 'm-step1', profileIdentity: null });
    expect(d.focused.at(-1)).toBe('settings-tab-general');
  });

  /** The template's rows per panel, read from the markup the screen inserted. */
  function panelOf(d: ReturnType<typeof dom>, rowId: string): string {
    const markup = d.html.join('');
    for (const m of markup.matchAll(/<div class="sect" id="s-(\w+)"[\s\S]*?(?=<div class="sect" id="s-|<button[^>]*m-settings-back|$)/g)) if (m[0].includes(`id="${rowId}"`)) return m[1];
    return '';
  }

  it.each([
    ['general', ['c-lang', 'c-purist']],
    ['input', ['c-devs', 'r-tj', 'settings-tilt', 'r-vib', 'r-tf', 'r-ta']],
    ['display', ['c-fx', 'c-gimmicks', 'c-fps']],
    ['sound', ['c-sound', 'settings-volume-row', 'settings-music-volume-row', 'settings-ui-volume-row', 'c-point-sound']],
  ])('%s panel holds its controls', (panel, rows) => {
    const d = render(['mouse'], { hasTilt: false, hasCoarse: false });
    for (const row of rows) expect(panelOf(d, row), row).toBe(panel);
  });

  it('links each tab to its panel and each panel back to its tab', () => {
    const d = render(['mouse'], { hasTilt: false, hasCoarse: false });
    const markup = d.html.join('');
    for (const [i, id] of ['general', 'input', 'display', 'sound'].entries()) {
      const tab = tabs(d)[i] as unknown as { id: string; getAttribute(k: string): string | null };
      expect(tab.getAttribute('aria-controls')).toBe('s-' + id);
      expect(tab.id).toBe('settings-tab-' + id);
      expect(markup).toContain(`id="s-${id}" role="tabpanel" aria-labelledby="settings-tab-${id}"`);
    }
  });
});


describe('Display grouping (#1625)', () => {
  function mount(purist = false, gimmicks = true) {
    const d = dom(), saveSettings = vi.fn();
    const fx = { gimmicks, clouds: true, sun: false, sea: true, shadows: false, particles: true, fps: false };
    const session = { bindings: DEFAULT_BINDINGS, tiltSensitivity: 5, fx, profile: null, purist };
    const ctx = { hasFine: true, hasCoarse: false, hasTilt: false, session,
      query: { get features() { return { gimmicks: !session.purist }; }, tiltReady: true, tiltDenied: false, inputSelection: () => ['mouse'] },
      actions: { saveSettings }, profileActions: {}, router: { show() {} },
    } as unknown as UiContext;
    const screen = mountSettings(d.root, ctx); screen.render();
    const buttons = (id: string) => d.get(id).children as { className: string; textContent: string; disabled: boolean; click(): void; getAttribute(k: string): string | null }[];
    return { d, session, fx, screen, buttons, saveSettings };
  }
  it('groups only the five graphics chips, before named Gimmicks and FPS switches', () => {
    const f = mount();
    expect(f.buttons('c-fx').map(b => b.textContent.replace('✓ ', ''))).toEqual(['Wolken', 'Sonne', 'Meer', 'Schatten', 'Partikel']);
    const html = f.d.html.join('');
    expect(html).toContain('data-i18n="screens.settings.graphics"');
    expect(html).not.toContain('screens.settings.extras');
    expect(html.indexOf('id="c-fx"')).toBeLessThan(html.indexOf('id="c-gimmicks"'));
    expect(html.indexOf('id="c-gimmicks"')).toBeLessThan(html.indexOf('id="c-fps"'));
    for (const key of ['gimmicks', 'fps']) {
      const b = f.buttons('c-' + key)[0];
      expect(b.className).toBe('swt');
      expect(b.getAttribute('role')).toBe('switch');
      expect(b.getAttribute('aria-labelledby')).toBe('l-' + key);
    }
  });
  it('keeps the loaded choices, and every control changes only its own flag and saves', () => {
    const f = mount();
    const before = { ...f.fx };
    expect(f.saveSettings).not.toHaveBeenCalled();
    const keys = ['clouds', 'sun', 'sea', 'shadows', 'particles', 'gimmicks', 'fps'] as const;
    keys.forEach((key, i) => {
      const previous = { ...f.fx };
      (i < 5 ? f.buttons('c-fx')[i] : f.buttons('c-' + key)[0]).click();
      expect(f.fx).toEqual({ ...previous, [key]: !previous[key] });
    });
    expect(f.saveSettings).toHaveBeenCalledTimes(7);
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
