import type { ProfileStats, Settings } from '../config/types';
import { levelFor } from '../profile/economy';
import { visibleFeatures } from '../profile/features';
import type { AccountView } from '../ui/contracts/account';

interface NudgeDeps {
  settings: Pick<Settings, 'purist' | 'accountNudgeLastShown'>;
  stats(): Pick<ProfileStats, 'xp' | 'games'> | undefined;
  account(): AccountView | undefined;
  /** Identity must resolve before a returning signed-in player could see a guest hint. */
  ready(): boolean;
  now(): Date;
  save(): void;
}

/** Page-session latch plus a persisted, local-calendar-day limit. Only an actual display consumes it. */
export function createAccountNudge(d: NudgeDeps): { readonly due: boolean; shown(): void } {
  let shown = false;
  function due(): boolean {
    const account = d.account(), stats = d.stats();
    if (shown || !d.ready() || !account?.enabled || account.session || account.busy || account.pendingConfirmation || account.pendingDeletion || !visibleFeatures(d.settings).accountNudges) return false;
    if (account.status === 'error' || account.status === 'unavailable' || account.status === 'rate-limited' || account.status === 'cloud-deleted') return false;
    if (!stats || (levelFor(stats.xp) < 2 && stats.games < 1)) return false;
    const now = d.now(), dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    return d.settings.accountNudgeLastShown === 0 || d.settings.accountNudgeLastShown < dayStart;
  }
  return {
    get due() { return due(); },
    shown() {
      if (!due()) return;
      shown = true;
      d.settings.accountNudgeLastShown = d.now().getTime();
      d.save();
    },
  };
}
