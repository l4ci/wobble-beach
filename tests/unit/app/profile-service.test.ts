import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Profile, ProfileStats } from '../../../src/storage/types';
import { newProfileStats } from '../../../src/profile/model';

vi.mock('../../../src/app/host', () => ({
  S: { mode: '2p', profiles: [], coopProf: [], stats: {}, level: 0, turbo: false, setsMode: 1 },
  match: { score: [15, 10], sets: [1, 0], maxDeficit: [0, 0], playSeconds: 90 },
}));
vi.mock('../../../src/app/persistence', () => ({ saveStatsOf: vi.fn() }));
vi.mock('../../../src/ui/context', () => ({ hasFine: true }));
vi.mock('../../../src/ui/components/toast', () => ({ toast: vi.fn() }));
vi.mock('../../../src/ui/screens/profile', () => ({ updateProfileButton: vi.fn() }));
vi.mock('../../../src/game/skins', () => ({ assignMenuSkins: vi.fn() }));

import { S } from '../../../src/app/host';
import { recordProfileGame } from '../../../src/app/profile-service';
import { saveStatsOf } from '../../../src/app/persistence';

afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); vi.clearAllMocks(); });

describe('recordProfileGame', () => {
  it('reads each profile side’s local hour independently across the owl cutoff', () => {
    vi.useFakeTimers();
    vi.spyOn(Date.prototype, 'getHours').mockReturnValueOnce(4).mockReturnValueOnce(5);
    S.profiles = [{ id: 'left', name: 'Left' }, { id: 'right', name: 'Right' }] as Profile[];
    S.coopProf = ['left', 'right'];
    const stats: Record<string, ProfileStats> = { left: newProfileStats(), right: newProfileStats() };
    S.stats = stats;

    recordProfileGame(0, { longest: 7, rally: 0, smashes: [3, 1], faults: [2, 0], touches: [40, 30] });

    expect(stats.left.secret.owl).toBe(1);
    expect(stats.right.secret.owl).toBeUndefined();
    expect(saveStatsOf).toHaveBeenCalledWith('left');
    expect(saveStatsOf).toHaveBeenCalledWith('right');
  });
});
