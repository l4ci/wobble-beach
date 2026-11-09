import { describe, expect, it } from 'vitest';
import { createAccountNudge } from '../../../src/app/account-nudge';
import { defaultSettings } from '../../../src/storage/settings-codec';
import type { AccountView } from '../../../src/ui/contracts/account';

function fixture() {
  const settings = defaultSettings();
  const stats = { xp: 100, games: 0 };
  const account: AccountView = { enabled: true, session: null, pendingConfirmation: false, busy: false, status: 'idle' };
  const state = { now: new Date(2026, 10, 5, 23, 59), ready: true, saves: 0, account: account as AccountView | undefined };
  const nudge = createAccountNudge({ settings, stats: () => stats, account: () => state.account, ready: () => state.ready, now: () => state.now, save: () => { state.saves++; } });
  return { settings, stats, state, nudge };
}

describe('main-menu account reminder cadence', () => {
  it('starts at level 2 or one completed match, and inspection does not consume it', () => {
    const f = fixture(); f.stats.xp = 99;
    expect(f.nudge.due).toBe(false);
    f.stats.xp = 100;
    expect(f.nudge.due).toBe(true);
    expect(f.nudge.due).toBe(true);
    expect(f.settings.accountNudgeLastShown).toBe(0);
    f.stats.xp = 0; f.stats.games = 1;
    expect(f.nudge.due).toBe(true);
  });
  it('records actual display once and stays latched across midnight in the same page session', () => {
    const f = fixture(); f.nudge.shown();
    expect(f.settings.accountNudgeLastShown).toBe(new Date(2026, 10, 5, 23, 59).getTime());
    expect(f.state.saves).toBe(1);
    f.state.now = new Date(2026, 10, 6, 0, 1);
    expect(f.nudge.due).toBe(false);
    f.nudge.shown(); expect(f.state.saves).toBe(1);
  });
  it('uses local calendar days rather than a rolling 24-hour wait, and suppresses future timestamps', () => {
    const f = fixture();
    f.settings.accountNudgeLastShown = new Date(2026, 10, 5, 0, 0).getTime();
    expect(f.nudge.due).toBe(false);
    f.state.now = new Date(2026, 10, 6, 0, 0);
    expect(f.nudge.due).toBe(true);
    f.settings.accountNudgeLastShown = new Date(2026, 10, 7, 0, 0).getTime();
    expect(f.nudge.due).toBe(false);
  });
  it('waits for resolved identity and never consumes ineligible hints', () => {
    const f = fixture(); f.state.ready = false;
    expect(f.nudge.due).toBe(false); f.nudge.shown();
    expect(f.state.saves).toBe(0);
    f.state.ready = true; expect(f.nudge.due).toBe(true);
    f.settings.purist = true; expect(f.nudge.due).toBe(false);
    f.settings.purist = false;
    for (const change of [{ enabled: false }, { busy: true }, { pendingConfirmation: true }, { pendingDeletion: true }, { session: { accountId: 'a', email: 'p@example.com', csrfToken: 'c', isAdmin: false } }, { status: 'error' as const }, { status: 'unavailable' as const }]) {
      const previous = f.state.account;
      f.state.account = { ...previous!, ...change };
      expect(f.nudge.due).toBe(false); f.nudge.shown();
      expect(f.state.saves).toBe(0);
      f.state.account = previous;
    }
    f.state.account = undefined; expect(f.nudge.due).toBe(false);
  });
});
