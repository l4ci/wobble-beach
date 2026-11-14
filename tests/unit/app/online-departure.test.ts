import { expect, it } from 'vitest';
import { createAfkSettlement } from '../../../src/app/afk-settlement';
import { createFxState } from '../../../src/fx/state';
import { createAppState } from '../../../src/game/state';
import { seededRng } from '../../../src/sim/rng';
import { MemoryRepository } from '../../../src/storage/memory-repository';
import { normProfile } from '../../../src/storage/profile-codec';
import { newProfileStats } from '../../../src/profile/model';

function fixture() {
  const S = createAppState({ createFxState, rng: seededRng(1) }).session;
  const repo = new MemoryRepository(() => 'profile');
  const mine = normProfile({ name: 'Player', color: 'Blau', country: 'DE' }, () => 'mine')!;
  S.profile = mine; S.profiles = [mine]; S.stats[mine.id] = { ...newProfileStats(), rewardStreak: 7 };
  S.mode = 'online'; S.online.phase = 'playing'; S.online.side = 0;
  const settlement = createAfkSettlement({ session: S, repo, hour: () => 12, schedule: () => () => {}, reportSave() {}, saveProfile() {}, announceUnlocks() {}, refreshProfileButton() {} });
  return { S, repo, mine, settlement };
}

it('persists a streak reset after the first point so a tab close cannot keep the old streak', async () => {
  const { S, repo, mine, settlement } = fixture();
  await repo.saveStats(mine.id, S.stats[mine.id]);
  await settlement.track();
  expect(await repo.loadStats(mine.id)).toMatchObject({ rewardStreak: 7 });
  S.match.score = [0, 1];
  await settlement.track();
  expect(await repo.loadStats(mine.id)).toMatchObject({ rewardStreak: 0, games: 0 });
});

it('keeps the original streak through reconnect, then restores it for an uncounted desync', async () => {
  const { S, repo, mine, settlement } = fixture();
  S.match.score = [0, 1];
  await settlement.track();
  S.online.phase = 'reconnecting';
  await settlement.track();
  S.online.phase = 'playing';
  await settlement.track();
  expect(await repo.loadStats(mine.id)).toMatchObject({ rewardStreak: 0, games: 0 });
  S.online.phase = 'ended'; S.online.endReason = 'desync';
  await settlement.track();
  expect(await repo.loadStats(mine.id)).toMatchObject({ rewardStreak: 7, games: 0, wins: 0, losses: 0, xp: 0 });
});

it('uses the prior streak on a real result and leaves no hold that can restore over the result', async () => {
  const { S, repo, mine, settlement } = fixture();
  S.match.score = [1, 0];
  await settlement.track();
  const outcome = { kind: 'departure' as const, id: 'match:departure', winner: 0 as const, evidence: { sets: [0, 0] as [number, number], score: [1, 0] as [number, number], setScores: [] } };
  await settlement.record(outcome);
  expect(await repo.loadStats(mine.id)).toMatchObject({ rewardStreak: 8, games: 1, wins: 1 });
  S.online.phase = 'ended'; S.online.endReason = 'desync';
  await settlement.track();
  expect(await repo.loadStats(mine.id)).toMatchObject({ rewardStreak: 8, games: 1, wins: 1 });
});

it('records the local leaver loss without rewards, and a fresh page reads the reset', async () => {
  const { S, repo, mine, settlement } = fixture();
  S.match.score = [1, 0];
  await settlement.track();
  await settlement.record({ kind: 'departure', id: 'match:departure', winner: 1, evidence: { sets: [0, 0], score: [1, 0], setScores: [] } });
  expect(await repo.loadStats(mine.id)).toMatchObject({ rewardStreak: 0, games: 1, losses: 1, xp: 0, gold: 0, afkReceipts: ['match:departure'] });
  const reboot = fixture();
  reboot.S.stats[mine.id] = await repo.loadStats(mine.id);
  await reboot.settlement.track();
  expect(reboot.S.stats[mine.id].rewardStreak).toBe(0);
});
