import { afterEach, expect, it, vi } from 'vitest';
import { mountSettings } from '../../../src/ui/screens/settings';
import { DEFAULT_BINDINGS } from '../../../src/config/bindings';
import { fakeDom } from './fake-dom';
import { fakePorts } from './fake-ports';
import type { SettingsPorts } from '../../../src/ui/screens/settings';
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
  const { get, root } = fakeDom({ hidden: true });
  vi.stubGlobal('MutationObserver', class { observe() {} });   // Settings ends a capture when it is hidden
  vi.stubGlobal('navigator', {});
  get('version').textContent = 'v1.2.3';
  const open = vi.fn(), openCredits = vi.fn(), openFeedback = vi.fn();
  const ctx = fakePorts<SettingsPorts>({ router: { show: vi.fn() }, session: { fx: {}, profile: null, bindings: DEFAULT_BINDINGS }, query: { features: { gimmicks: true }, inputSelection: () => [], twoHumans: () => false, matchOverview: { participants: [] } },
    actions: { returnFromSettings: vi.fn(), secret: vi.fn(), setLanguage: vi.fn(), openCredits, openFeedback }, cloud: { admin: { view: { allowed }, open } } });
  const settings = mountSettings(root, ctx);
  settings.show(from as never);
  return { get, open, openCredits, openFeedback };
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
/** #3096: the form is told on which screen the player opened the settings. */
it('opens the feedback form from the About section, never over a match', () => {
  const { get, openFeedback } = setup(false);
  expect(get('r-feedback').hidden).toBe(false);
  get('settings-feedback').click(); expect(openFeedback).toHaveBeenCalledExactlyOnceWith('m-step1');
  const online = setup(false, { kind: 'screen', screen: 'm-online', profileIdentity: null });
  online.get('settings-feedback').click(); expect(online.openFeedback).toHaveBeenCalledExactlyOnceWith('m-online');
  expect(setup(false, { kind: 'pause', profileIdentity: null, mode: 'bot', matchIdentity: 1, runner: null, roomCode: '' }).get('r-feedback').hidden).toBe(true);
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
