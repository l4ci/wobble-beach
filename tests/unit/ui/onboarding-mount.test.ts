import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountOnboarding, type OnboardingPorts } from '../../../src/ui/screens/onboarding';
import { fakeDom } from './fake-dom';

vi.mock('../../../src/ui/i18n-dom', () => ({ applyI18n: () => {} }));
vi.mock('../../../src/ui/components/chips', () => ({ chips: () => {} }));
vi.mock('../../../src/ui/components/input-selection', () => ({ inputSelectionChips: () => {} }));
vi.mock('../../../src/ui/components/toast', () => ({ toast: () => {} }));
vi.mock('../../../src/ui/screens/profile', () => ({ renderCountrySelect: () => {} }));

/** Only the members `OnboardingPorts` declares. */
function ports() {
  const createFromDraft = vi.fn(() => ({ name: 'Zed' })), show = vi.fn(), refreshButton = vi.fn(), render = vi.fn(), setLanguage = vi.fn();
  const ctx = {
    hasFine: true, hasCoarse: false, hasTilt: false, hasGamepadApi: false, deviceEnv: () => ({ coarseOnly: false, shortSide: 900, gamepads: 0 }),
    router: { show }, actions: { requestTilt: vi.fn(), setLanguage }, profileActions: { createFromDraft, refreshButton },
    query: { tiltDenied: false }, screens: { mainMenu: { render } },
  } as unknown as OnboardingPorts;
  return { ctx, createFromDraft, show, refreshButton, render, setLanguage };
}

/** The welcome language `<select>` takes its options through `add`, which the generic double lacks. */
function withLanguageSelect(d: ReturnType<typeof fakeDom>) { Object.assign(d.get('ob-lang'), { add: vi.fn() }); }

afterEach(() => vi.unstubAllGlobals());

describe('onboarding mount', () => {
  it('mounts with its create button and opens a draft on render', () => {
    vi.stubGlobal('Option', class { constructor(public text: string, public value: string) {} });
    const d = fakeDom(), p = ports();
    withLanguageSelect(d);
    const screen = mountOnboarding(d.root, p.ctx);
    expect(screen.def.primary).toBe('ob-go');
    expect(d.get('ob-go')).toBeDefined();
    expect(screen.previewColor).toBeNull();
    screen.render();
    expect(screen.previewColor).toBe('Orange');
  });
  it('creates the profile from the trimmed draft name and returns to the main menu', () => {
    vi.stubGlobal('Option', class { constructor(public text: string, public value: string) {} });
    const d = fakeDom(), p = ports();
    withLanguageSelect(d);
    const screen = mountOnboarding(d.root, p.ctx);
    screen.render();
    d.get('ob-name').fire('input', { target: { value: '  Zed  ' } });
    d.get('ob-go').fire('click');
    expect(p.createFromDraft).toHaveBeenCalledWith(expect.objectContaining({ name: 'Zed', color: 'Orange', country: 'DE' }));
    expect(p.show).toHaveBeenCalledWith('m-step1');
    expect(p.refreshButton).toHaveBeenCalledOnce();
    expect(p.render).toHaveBeenCalledOnce();
    expect(screen.previewColor).toBeNull();
  });
});
