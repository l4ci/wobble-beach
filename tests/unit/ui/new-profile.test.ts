import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountNewProfile, type NewProfilePorts } from '../../../src/ui/screens/new-profile';
import type { NewProfile } from '../../../src/ui/contracts/actions';
import { toast } from '../../../src/ui/components/toast';
import { t } from '../../../src/i18n';
import { fakeDom } from './fake-dom';
import { fakePorts } from './fake-ports';

vi.mock('../../../src/ui/i18n-dom', () => ({ applyI18n() {} }));
vi.mock('../../../src/ui/components/toast', () => ({ toast: vi.fn() }));
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

const SUGGESTED: NewProfile = { name: 'Suggested', country: 'DE', color: 'Blau' };

function setup(phase: 'menu' | 'paused' = 'menu') {
  vi.stubGlobal('Option', class {});
  const d = fakeDom({ hidden: true });
  const show = vi.fn((id: string) => { d.get(id).hidden = false; }), to = vi.fn(), saveSettings = vi.fn();
  const draft = vi.fn(() => ({ ...SUGGESTED })), create = vi.fn((made: NewProfile) => ({ ...made, id: 'new' }) as never);
  const screen = mountNewProfile(d.root, fakePorts<NewProfilePorts>({
    router: { show }, home: { to }, actions: { saveSettings }, profileActions: { draft, create }, query: { phase, features: { skins: true } },
  }));
  const type = (value: string) => { d.get('np-name').value = value; d.get('np-name').fire('input'); };
  const choose = (value: string) => { d.get('np-country').value = value; d.get('np-country').fire('change'); };
  return { ...d, screen, show, to, saveSettings, draft, create, type, choose };
}

describe('New profile (#2888)', () => {
  it('opens with a suggestion and creates nothing before Create, whatever is edited', () => {
    const s = setup();
    s.screen.open();
    expect(s.show).toHaveBeenCalledExactlyOnceWith('m-newprofile');
    expect(s.get('np-name').value).toBe('Suggested');
    expect(s.get('m-title').textContent).toBe(t('screens.profile.new'));
    s.type('Zoe'); s.choose('FR'); s.get('np-rnd').click(); s.screen.render();
    expect(s.create).not.toHaveBeenCalled();
    expect(s.saveSettings).not.toHaveBeenCalled();
  });
  it('Create passes the edited draft once, then saves, goes back and says so', () => {
    const s = setup();
    s.screen.open(); s.type('  Zoe  '); s.choose('FR');
    s.get('np-create').click(); s.get('np-create').click();
    expect(s.create).toHaveBeenCalledExactlyOnceWith({ name: 'Zoe', country: 'FR', color: 'Blau' });
    expect(s.saveSettings).toHaveBeenCalledOnce();
    expect(s.create.mock.invocationCallOrder[0]).toBeLessThan(s.saveSettings.mock.invocationCallOrder[0]);
    expect(s.to).toHaveBeenCalledExactlyOnceWith('m-step1');
    expect(toast).toHaveBeenCalledExactlyOnceWith(t('screens.profile.toastNew', { name: 'Zoe' }));
  });
  it('the dice puts another name into the field and the draft', () => {
    const s = setup();
    s.screen.open(); s.get('np-rnd').click();
    const rolled = s.get('np-name').value;
    expect(rolled).not.toBe('Suggested');
    s.get('np-create').click();
    expect(s.create).toHaveBeenCalledExactlyOnceWith({ ...SUGGESTED, name: rolled });
  });
  it('creates nothing while a game is paused and stays open', () => {
    const s = setup('paused');
    s.screen.open(); s.get('np-create').click();
    expect(s.create).not.toHaveBeenCalled();
    expect(s.saveSettings).not.toHaveBeenCalled();
    expect(s.to).not.toHaveBeenCalled();
  });
  it('the X leaves nothing behind: no profile, no save, and a fresh suggestion next time', () => {
    const s = setup();
    s.screen.open(); s.type('Zoe'); s.get('np-back').click();
    expect(s.to).toHaveBeenCalledExactlyOnceWith('m-step1');
    s.get('np-create').click();
    expect(s.create).not.toHaveBeenCalled();
    expect(s.saveSettings).not.toHaveBeenCalled();
    s.screen.open();
    expect(s.draft).toHaveBeenCalledTimes(2);
    expect(s.get('np-name').value).toBe('Suggested');
  });
});
