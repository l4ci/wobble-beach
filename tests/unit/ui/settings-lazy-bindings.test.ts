import { afterEach, expect, it, vi } from 'vitest';
import { mountSettings } from '../../../src/ui/screens/settings';
import type { LazyPart } from '../../../src/ui/screens/types';
import { DEFAULT_BINDINGS } from '../../../src/config/bindings';
import { fakeDom } from './fake-dom';
import { fakePorts } from './fake-ports';
import type { SettingsPorts } from '../../../src/ui/screens/settings';
// The bindings panel is the Input tab's content (#2089), behind a button since #2589: Settings asks its part for it only when the player opens the panel.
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
  const { root, get } = fakeDom({ hidden: true });
  vi.stubGlobal('MutationObserver', class { observe() {} });
  vi.stubGlobal('navigator', {});
  const render = vi.fn();
  const mountSettingsBindings = vi.fn(() => ({ render, cancel() {}, notSaved: () => false }));
  let arrived: BindingsModule | null = null;
  const waiting: ((m: BindingsModule) => void)[] = [];
  const use = vi.fn((then: (m: BindingsModule) => void) => { if (arrived) then(arrived); else waiting.push(then); });
  const part: LazyPart<BindingsModule> = { ready: () => arrived, use };
  const arrive = () => { arrived = { mountSettingsBindings } as unknown as BindingsModule; for (const then of waiting.splice(0)) then(arrived); };
  const ctx = fakePorts<SettingsPorts>({ router: { show: vi.fn() }, session: { fx: {}, profile: null, bindings: DEFAULT_BINDINGS, devs: [] }, query: { features: { gimmicks: true }, inputSelection: () => [], twoHumans: () => false },
    actions: {} });
  tabPicks.length = 0;
  const settings = mountSettings(root, ctx, undefined, part);
  return { settings, use, mountSettingsBindings, render, arrive, toggle: () => get('settings-bindings-toggle').click(), pick: (id: string) => tabPicks.at(-1)!(id) };
}

it('opens on the General tab without asking for the bindings panel', () => {
  const { settings, use, mountSettingsBindings } = setup();
  settings.show({ kind: 'screen', screen: 'm-online', profileIdentity: null } as never);
  settings.render();
  expect(use).not.toHaveBeenCalled();
  expect(mountSettingsBindings).not.toHaveBeenCalled();
});

it('does not fetch the bindings panel on the Input tab; the button fetches it and draws it once it arrived', () => {
  const { settings, use, mountSettingsBindings, render, arrive, pick, toggle } = setup();
  settings.show({ kind: 'screen', screen: 'm-online', profileIdentity: null } as never);
  pick('input');
  expect(use).not.toHaveBeenCalled();
  toggle();
  expect(use).toHaveBeenCalled();
  expect(mountSettingsBindings).not.toHaveBeenCalled();
  arrive();
  expect(mountSettingsBindings).toHaveBeenCalledTimes(1);
  expect(render).toHaveBeenCalled();
  pick('general');
  pick('input');
  expect(mountSettingsBindings).toHaveBeenCalledTimes(1);
});
