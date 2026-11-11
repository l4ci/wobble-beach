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
});

describe('profileActionGroups', () => {
  it('shows Stats and Delete on the settings tab', () => {
    expect(profileActionGroups('settings', true)).toEqual({ stats: true, delete: true });
  });

  it('hides Delete mid-game, where deleting would change the active player', () => {
    expect(profileActionGroups('settings', false)).toEqual({ stats: true, delete: false });
  });

  it('shows neither on the account tab', () => {
    expect(profileActionGroups('account', true)).toEqual({ stats: false, delete: false });
  });
});

describe('profileSwitchOptions', () => {
  it('lists the profiles and then the new entry', () => {
    expect(profileSwitchOptions([{ id: 'a', name: 'Ada' }, { id: 'b', name: 'Bo' }], 'New')).toEqual([
      { value: 'a', label: '👤 Ada' }, { value: 'b', label: '👤 Bo' }, { value: '__new', label: 'New' },
    ]);
  });
});
