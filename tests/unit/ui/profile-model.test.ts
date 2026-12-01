import { describe, expect, it } from 'vitest';
import { profileActionGroups, profileSwitchOptions, profileTabs, resolveProfileTab } from '../../../src/ui/screens/profile';

describe('resolveProfileTab', () => {
  it('keeps the requested tab when it exists', () => {
    expect(resolveProfileTab('settings', true, true)).toBe('settings');
    expect(resolveProfileTab('account', true, true)).toBe('account');
  });

  it('falls back to settings when the account service is off', () => {
    expect(resolveProfileTab('account', false, true)).toBe('settings');
  });

  it('lands on the account tab without a profile, whatever was asked', () => {
    expect(resolveProfileTab('settings', true, false)).toBe('account');
    expect(resolveProfileTab('settings', false, false)).toBe('account');
    expect(resolveProfileTab('account', false, false)).toBe('account');
  });

  it('keeps the invite tab only while it is offered (signed in, not purist), else falls back to settings', () => {
    expect(resolveProfileTab('invite', true, true, true)).toBe('invite');
    expect(resolveProfileTab('invite', true, true, false)).toBe('settings');
    expect(resolveProfileTab('invite', true, false, true)).toBe('account');
  });
});

describe('profileTabs', () => {
  it('has one tab per available pane, each wired to its pane', () => {
    expect(profileTabs(true, true).map(x => [x.id, x.controls, x.elId])).toEqual([
      ['settings', 'pf-pane-settings', 'pf-tab-settings'],
      ['account', 'pf-account', 'pf-tab-account'],
    ]);
    expect(profileTabs(true, false).map(x => x.id)).toEqual(['settings']);
    expect(profileTabs(false, true).map(x => x.id)).toEqual(['account']);
    expect(profileTabs(false, false)).toEqual([]);
  });

  it('adds the invite tab after Konto only when it is offered (signed in, not purist)', () => {
    expect(profileTabs(true, true, true).map(x => [x.id, x.controls, x.elId])).toEqual([
      ['settings', 'pf-pane-settings', 'pf-tab-settings'],
      ['account', 'pf-account', 'pf-tab-account'],
      ['invite', 'pf-invite', 'pf-tab-invite'],
    ]);
    expect(profileTabs(true, true, false).map(x => x.id)).toEqual(['settings', 'account']);
    expect(profileTabs(true, false, true).map(x => x.id)).toEqual(['settings']);
  });
});

describe('profileActionGroups', () => {
  it('shows only Delete on the settings tab; stats open from the main menu', () => {
    expect(profileActionGroups('settings', true)).toEqual({ delete: true });
  });

  it('hides Delete mid-game, where deleting would change the active player', () => {
    expect(profileActionGroups('settings', false)).toEqual({ delete: false });
  });

  it('hides Delete on the account tab', () => {
    expect(profileActionGroups('account', true)).toEqual({ delete: false });
  });

  it('hides Delete on the invite tab', () => {
    expect(profileActionGroups('invite', true)).toEqual({ delete: false });
  });
});

describe('profileSwitchOptions', () => {
  it('lists the profiles and then the new entry', () => {
    expect(profileSwitchOptions([{ id: 'a', name: 'Ada' }, { id: 'b', name: 'Bo' }], 'New')).toEqual([
      { value: 'a', label: 'Ada', icon: expect.objectContaining({ id: 'mark:person' }) }, { value: 'b', label: 'Bo', icon: expect.objectContaining({ id: 'mark:person' }) }, { value: '__new', label: 'New' },
    ]);
  });
});
