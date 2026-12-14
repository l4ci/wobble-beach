import { afterEach, expect, it, vi } from 'vitest';
import { mountSettings } from '../../../src/ui/screens/settings';
import type { UiContext } from '../../../src/ui/context';
import type { LazyPart } from '../../../src/ui/screens/types';
import { DEFAULT_BINDINGS } from '../../../src/config/bindings';
import { stubDocument } from './fake-dom';
// The bindings panel is the Input tab's content (#2089): Settings asks its part for it only when that tab shows.
// Only the part may hand Settings the panel; this import must never draw it.
vi.mock('../../../src/ui/screens/settings-bindings', () => ({ mountSettingsBindings: () => { throw new Error('bindings panel drawn from a static import'); } }));
vi.mock('../../../src/ui/components/chips', () => ({ keepControlFocus: (_scope: unknown, rebuild: () => void) => rebuild(), chips() {} }));
vi.mock('../../../src/ui/components/dropdown', () => ({ dropdown() {} }));
vi.mock('../../../src/ui/components/input-selection', () => ({ inputSelectionChips() {} }));
vi.mock('../../../src/ui/components/tilt-sensitivity', () => ({ mountTiltSensitivity: () => ({ render() {} }) }));
const tabPicks: ((id: string) => void)[] = [];
vi.mock('../../../src/ui/components/tab-row', () => ({ tabRow: (_el: unknown, _tabs: unknown, _active: string, onSelect: (id: string) => void) => { tabPicks.push(onSelect); } }));
afterEach(() => vi.unstubAllGlobals());

type BindingsModule = typeof import('../../../src/ui/screens/settings-bindings');

function setup() {
  function node() {
    return { classList: { toggle() {}, add() {} }, hidden: true, textContent: '', style: { setProperty() {} }, disabled: false,
      addEventListener() {}, querySelectorAll: () => [], querySelector: () => null,
      insertAdjacentHTML() {}, append() {}, appendChild() {}, replaceChildren() {}, setAttribute() {}, focus() {} };
  }
  const nodes = new Map<string, ReturnType<typeof node>>();
  const get = (id: string) => { if (!nodes.has(id)) nodes.set(id, node()); return nodes.get(id)!; };
  stubDocument({ getElementById: get, createElement: node, activeElement: null });
  vi.stubGlobal('MutationObserver', class { observe() {} });
  vi.stubGlobal('navigator', {});
  const render = vi.fn();
  const mountSettingsBindings = vi.fn(() => ({ render, cancel() {} }));
  let arrived: BindingsModule | null = null;
  const waiting: ((m: BindingsModule) => void)[] = [];
  const use = vi.fn((then: (m: BindingsModule) => void) => { if (arrived) then(arrived); else waiting.push(then); });
  const part: LazyPart<BindingsModule> = { ready: () => arrived, use };
  const arrive = () => { arrived = { mountSettingsBindings } as unknown as BindingsModule; for (const then of waiting.splice(0)) then(arrived); };
  const ctx = { router: { show: vi.fn() }, session: { fx: {}, profile: null, bindings: DEFAULT_BINDINGS, devs: [] }, query: { phase: 'menu', features: { gimmicks: true }, inputSelection: () => [], twoHumans: () => false },
    actions: {}, screens: { matchSetup: { render() {} } } } as unknown as UiContext;
  tabPicks.length = 0;
  const settings = mountSettings(node() as unknown as HTMLElement, ctx, undefined, part);
  return { settings, use, mountSettingsBindings, render, arrive, pick: (id: string) => tabPicks.at(-1)!(id) };
}

it('opens on the General tab without asking for the bindings panel', () => {
  const { settings, use, mountSettingsBindings } = setup();
  settings.show({ kind: 'screen', screen: 'm-online', profileIdentity: null } as never);
  settings.render();
  expect(use).not.toHaveBeenCalled();
  expect(mountSettingsBindings).not.toHaveBeenCalled();
});

it('fetches the bindings panel when the Input tab first shows and draws it once it arrived', () => {
  const { settings, use, mountSettingsBindings, render, arrive, pick } = setup();
  settings.show({ kind: 'screen', screen: 'm-online', profileIdentity: null } as never);
  pick('input');
  expect(use).toHaveBeenCalled();
  expect(mountSettingsBindings).not.toHaveBeenCalled();
  arrive();
  expect(mountSettingsBindings).toHaveBeenCalledTimes(1);
  expect(render).toHaveBeenCalled();
  pick('general');
  pick('input');
  expect(mountSettingsBindings).toHaveBeenCalledTimes(1);
});
