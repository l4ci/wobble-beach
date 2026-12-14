import { afterEach, expect, it, vi } from 'vitest';
import { mountSettings } from '../../../src/ui/screens/settings';
import type { UiContext } from '../../../src/ui/context';
import { DEFAULT_BINDINGS } from '../../../src/config/bindings';
import { stubDocument } from './fake-dom';
// The binding editor has its own tests (settings-bindings.test.ts) and needs a real DOM.
vi.mock('../../../src/ui/screens/settings-bindings', () => ({ mountSettingsBindings: () => ({ render() {}, cancel() {} }) }));

vi.mock('../../../src/ui/components/chips', () => ({ keepControlFocus: (_scope: unknown, rebuild: () => void) => rebuild(), chips() {} }));
const dropdowns: { labels: string[] }[] = [];
vi.mock('../../../src/ui/components/dropdown', () => ({ dropdown(_host: unknown, options: { label: string }[]) { dropdowns.push({ labels: options.map(o => o.label) }); } }));
vi.mock('../../../src/ui/components/input-selection', () => ({ inputSelectionChips() {} }));
vi.mock('../../../src/ui/components/tilt-sensitivity', () => ({ mountTiltSensitivity: () => ({ render() {} }) }));
afterEach(() => vi.unstubAllGlobals());

/** #1126: the admin entry and the version number moved from the home screen into the settings. */
function setup(allowed: boolean, from: object = { kind: 'screen', screen: 'm-step1', profileIdentity: null }) {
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
  get('version').textContent = 'v1.2.3';
  const open = vi.fn(), openCredits = vi.fn();
  const ctx = { router: { show: vi.fn() }, session: { fx: {}, profile: null, bindings: DEFAULT_BINDINGS }, query: { phase: 'menu', features: { gimmicks: true }, inputSelection: () => [], twoHumans: () => false, matchOverview: { participants: [] } },
    actions: { returnFromSettings: vi.fn(), secret: vi.fn(), setLanguage: vi.fn(), openCredits }, admin: { view: { allowed }, open },
    screens: { matchSetup: { render() {} } } } as unknown as UiContext;
  const settings = mountSettings(node() as unknown as HTMLElement, ctx);
  settings.show(from as never);
  return { get, open, openCredits };
}

it('shows the version number in the settings', () => {
  expect(setup(false).get('settings-version').textContent).toBe('v1.2.3');
});
it('hides the admin entry for non-admins and does not open the admin screen', () => {
  const { get, open } = setup(false);
  expect(get('r-admin').hidden).toBe(true);
  get('settings-admin').click(); expect(open).not.toHaveBeenCalled();
});
it('shows the admin entry for admins and opens the admin screen', () => {
  const { get, open } = setup(true);
  expect(get('r-admin').hidden).toBe(false);
  get('settings-admin').click(); expect(open).toHaveBeenCalledOnce();
});
/** #1233: the credits moved from the home screen into the About section. */
it('opens the credits from the About section', () => {
  const { get, openCredits } = setup(false);
  expect(get('r-credits').hidden).toBe(false);
  get('settings-credits').click(); expect(openCredits).toHaveBeenCalledOnce();
});
it('hides the credits link while the settings sit over a match', () => {
  const { get } = setup(false, { kind: 'pause', profileIdentity: null, mode: 'bot', matchIdentity: 1, runner: null, roomCode: '' });
  expect(get('r-credits').hidden).toBe(true);
});
it('labels every language with its English and its native name, the active German with its own name only', () => {
  dropdowns.length = 0;
  setup(false);
  const languages = dropdowns.find(d => d.labels.includes('English'))!.labels;
  expect(languages).toEqual(['Deutsch', 'English', 'Spanish / Español', 'Italian / Italiano', 'Polish / Polski', 'French / Français', 'Turkish / Türkçe', 'Danish / Dansk']);
});
