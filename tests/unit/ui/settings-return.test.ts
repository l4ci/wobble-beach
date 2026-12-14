import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountSettings } from '../../../src/ui/screens/settings';
import type { UiContext } from '../../../src/ui/context';
import { DEFAULT_BINDINGS } from '../../../src/config/bindings';
import { stubDocument } from './fake-dom';
// The binding editor has its own tests (settings-bindings.test.ts) and needs a real DOM.
vi.mock('../../../src/ui/screens/settings-bindings', () => ({ mountSettingsBindings: () => ({ render() {}, cancel() {} }) }));

const chipCalls: { options: { value: unknown }[]; onPick: (v: string) => void }[] = [];
vi.mock('../../../src/ui/components/chips', () => ({ keepControlFocus: (_scope: unknown, rebuild: () => void) => rebuild(), chips: (_el: unknown, options: { value: unknown }[], _v: unknown, onPick: (v: string) => void) => { chipCalls.push({ options, onPick }); } }));
const dropdownCalls: { options: { value: unknown }[]; onPick: (v: string) => void }[] = [];
vi.mock('../../../src/ui/components/dropdown', () => ({ dropdown: (_el: unknown, options: { value: unknown }[], _v: unknown, onPick: (v: string) => void) => { dropdownCalls.push({ options, onPick }); } }));
vi.mock('../../../src/ui/components/input-selection', () => ({ inputSelectionChips() {} }));
vi.mock('../../../src/ui/components/tilt-sensitivity', () => ({ mountTiltSensitivity: () => ({ render() {} }) }));
afterEach(() => vi.unstubAllGlobals());

function setup(extra: Record<string, unknown> = {}) {
  const nodes = new Map<string, ReturnType<typeof node>>();
  function node() {
    const listeners = new Map<string, () => void>();
    return { classList: { toggle() {}, add() {} }, hidden: true, textContent: '', style: { setProperty() {} }, disabled: false,
      addEventListener: (k: string, f: () => void) => listeners.set(k, f), click: () => listeners.get('click')?.(),
      querySelectorAll: () => [], querySelector: () => null,
      insertAdjacentHTML: (_p: string, html: string) => { for (const m of html.matchAll(/id="([^"]+)"/g)) nodes.set(m[1], node()); },
      append() {}, appendChild() {}, replaceChildren() {}, setAttribute() {}, focus() {},
    };
  }
  const get = (id: string) => { if (!nodes.has(id)) nodes.set(id, node()); return nodes.get(id)!; };
  stubDocument({ getElementById: get, createElement: node, activeElement: null });
  vi.stubGlobal('MutationObserver', class { observe() {} });   // Settings ends a capture when it is hidden
  vi.stubGlobal('navigator', {});
  const actions = { returnFromSettings: vi.fn(), secret: vi.fn(), setLanguage: vi.fn(), ...extra };
  const ctx = { router: { show: vi.fn() }, session: { fx: {}, profile: null, bindings: DEFAULT_BINDINGS }, query: { phase: 'menu', features: { gimmicks: true }, inputSelection: () => [] },
    actions, screens: { matchSetup: { render() {} } } } as unknown as UiContext;
  const settings = mountSettings(node() as unknown as HTMLElement, ctx);
  return { get, actions, settings };
}

it('Settings Back returns the captured token through the semantic command', () => {
  const { get, actions, settings } = setup();
  const token = { kind: 'screen', screen: 'm-online', profileIdentity: null };
  settings.show(token as never);
  get('m-settings-back').click();
  expect(actions.returnFromSettings).toHaveBeenCalledExactlyOnceWith(token);
});

describe('language dropdown (#940)', () => {
  const pickLang = (lang: string) => { dropdownCalls.filter(c => c.options.some(o => o.value === 'de')).at(-1)!.onPick(lang); };
  it('bump the polyglot counter when the language changed', async () => {
    const { actions, settings } = setup({ setLanguage: vi.fn().mockResolvedValue(true) });
    settings.show({ kind: 'screen', screen: 'm-online', profileIdentity: null } as never);
    pickLang('en'); await Promise.resolve(); await Promise.resolve();
    expect(actions.setLanguage).toHaveBeenCalledWith('en');
    expect(actions.secret).toHaveBeenCalledWith('polyglot');
  });
  it('bump nothing when the language stayed the same', async () => {
    const { actions, settings } = setup({ setLanguage: vi.fn().mockResolvedValue(false) });
    settings.show({ kind: 'screen', screen: 'm-online', profileIdentity: null } as never);
    pickLang('de'); await Promise.resolve(); await Promise.resolve();
    expect(actions.secret).not.toHaveBeenCalled();
  });
});
