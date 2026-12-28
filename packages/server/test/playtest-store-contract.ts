import { describe, expect, it } from 'vitest';
import type { PlaytestVoteMessage } from '@wobble/shared/protocol';
import { PLAYTEST_KEEP_DAYS, type PlaytestStore } from '../src/playtest-store';

const DAY = 86_400_000, NOW = Date.UTC(2026, 11, 27, 12);
export const voteId = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
export const vote = (n: number, over: Partial<PlaytestVoteMessage> = {}): PlaytestVoteMessage => ({ id: voteId(n), device: 'touch', mode: 'bot', votes: { crouch: 'up', dive: 'down' }, comment: '', ...over });

export function playtestStoreContract(name: string, make: (maxRows?: number) => Promise<PlaytestStore>) {
  describe(`2982 ${name} playtest votes`, () => {
    it('keeps one row per device number and takes the newest vote', async () => {
      const store = await make();
      expect(await store.save(vote(1), NOW)).toBe(true);
      expect(await store.save(vote(1, { device: 'gamepad', mode: 'online', votes: { spike: 'up' }, comment: 'Schön "schnell"' }), NOW + 5)).toBe(true);
      expect(await store.all()).toEqual([{ device: 'gamepad', mode: 'online', votes: { spike: 'up' }, comment: 'Schön "schnell"', at: NOW + 5 }]);
    });
    it('deletes the row when the player takes everything back', async () => {
      const store = await make();
      await store.save(vote(1), NOW); await store.save(vote(2), NOW);
      expect(await store.save(vote(1, { votes: {}, comment: '' }), NOW + 1)).toBe(true);
      expect(await store.all()).toHaveLength(1);
      expect(await store.save(vote(3, { votes: {}, comment: '' }), NOW + 1), 'nothing to delete').toBe(true);
      expect(await store.all()).toHaveLength(1);
    });
    it('refuses new devices once full, but still takes changes', async () => {
      const store = await make(2);
      await store.save(vote(1), NOW); await store.save(vote(2), NOW);
      expect(await store.save(vote(3), NOW)).toBe(false);
      expect(await store.save(vote(2, { comment: 'changed' }), NOW)).toBe(true);
      expect((await store.all()).map(r => r.comment).sort()).toEqual(['', 'changed']);
    });
    it('deletes a vote the stated days after its last change', async () => {
      expect(PLAYTEST_KEEP_DAYS).toBe(90);
      const store = await make();
      await store.save(vote(1), NOW - 90 * DAY - 1); await store.save(vote(2), NOW - 90 * DAY); await store.save(vote(3), NOW - 100 * DAY);
      await store.save(vote(3, { comment: 'again' }), NOW);
      expect(await store.purge(NOW)).toBe(1);
      expect((await store.all()).map(r => r.at).sort()).toEqual([NOW - 90 * DAY, NOW]);
    });
  });
}
