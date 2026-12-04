import { describe, expect, it } from 'vitest';
import { PRESETS, conflictRewardTiers } from '../../visual/presets';
import { newProfileStats } from '../../../src/profile/model';
import { openClaimCount } from '../../../src/profile/achievements';
import { createEconomyService } from '../../../src/app/economy-service';

describe('account conflict visual fixture', () => {
  it('pins server rewards before and after the unanswered economy request', async () => {
    const values = new Map(Object.entries(PRESETS.playerConflict));
    const economy = createEconomyService({
      kv: { get: key => values.get(key) ?? null, set: (key, value) => { values.set(key, value); }, remove: key => { values.delete(key); } },
      api: { usable: () => true, send: async () => ({ kind: 'unauthorized', status: 401, body: undefined, retryAfterMs: null }) },
      session: () => ({ accountId: 'acc1', csrfToken: 'csrf' }), online: () => true,
      newRequestId: () => 'request', changed() {}, pending: () => 0,
    });
    expect(economy.mode('p1')).toBe('live');
    await economy.refresh('p1');
    expect(economy.mode('p1')).toBe('live');
    const root = JSON.parse(PRESETS.playerConflict['bv.accounts.v1']);
    const saved = root.accounts.acc1.collection.find((doc: { key: string }) => doc.key === 'stats:p1').body;
    const stats = { ...newProfileStats(), ...saved };
    expect(openClaimCount(stats, undefined, conflictRewardTiers.tiers)).toBe(2);
    expect(economy.shown('p1')?.gold).toBe(0);
    expect(economy.quests('p1')).toBeNull();
  });
});
