import { afterEach, describe, expect, it } from 'vitest';
import { ROUTES } from '@wobble/shared/protocol';
import type { QuestState } from '../../../src/config/quests';
import { claimQuest } from '../../../src/profile/quest-model';
import { memoryWorld } from '../src/memory-world';
import { clientValuesOf, reconcileProfile, type ProfileFacts } from '../src/economy-reconcile';
import { closeAtOpening, decideQuestClaim, snapshotClaims } from '../src/quest-ledger';
import { accountHarness, harnessHttp } from './account-saves-contract';
import { ZONE, profileBody, questClient, statsBody } from './quest-fixtures';
import { DAY_MATCHES, dayMatches, dayProfiles, input, limits, ok, ticket, withDocs } from './quest-ledger-contract';

// The daily bonus (#3256) outside the store contract: the HTTP route, the economy opening and the reconcile report.
const closers: (() => Promise<void>)[] = [];
afterEach(async () => { for (const close of closers.splice(0)) await close(); });

const pid = dayProfiles()[0]!, BONUS = `${pid}:daily:1970-01-01:Z`;
const finished = (): QuestState => questClient.settleAll(pid, dayMatches()).state;
const collection = (quests: QuestState) => [
  { key: `profile:${pid}` as const, body: profileBody(pid), updatedAt: 1 },
  { key: `stats:${pid}` as const, body: { ...(statsBody(pid, ZONE) as object), quests }, updatedAt: 1 },
];

describe('quest claim route: the daily bonus', () => {
  it('books slot Z once, answers a repeat and refuses another request', async () => {
    const { store, auth } = memoryWorld(), f = await accountHarness(store, auth);
    await withDocs(f, f.proof, f.device, pid);
    for (const id of DAY_MATCHES) {
      await f.store.matches.issue(f.proof, f.device, ticket(id, 'bot', pid), limits);
      await f.store.matches.commit(f.proof, f.device, id, input(1, ok(id)));
    }
    const { app, headers } = await harnessHttp(f);
    closers.push(() => app.close());
    const post = (requestId: string) => app.inject({ method: 'POST', url: ROUTES.questClaim.path, headers, payload: JSON.stringify({ profileId: pid, questId: BONUS, requestId }) });
    const reply = { requestId: 'z1', profileId: pid, questId: BONUS, gold: 30 };
    const first = await post('z1');
    expect([first.statusCode, first.json()]).toEqual([200, reply]);
    const again = await post('z1');
    expect([again.statusCode, again.json()]).toEqual([200, reply]);
    const other = await post('z2');
    expect([other.statusCode, other.json()]).toEqual([409, { error: 'claimed' }]);
    expect((await f.store.ledger.entries(f.proof.accountId)).filter(e => e.ticketId === `quest:${BONUS}`)).toHaveLength(1);
  });
});

describe('economy opening: a bonus the save shows as claimed', () => {
  it('is closed on the server, so its claim books nothing', () => {
    const paid = claimQuest(finished(), BONUS, 300).state;
    const claimed = snapshotClaims(collection(paid), pid);
    expect(claimed).toContain(BONUS);
    const { state, closed } = closeAtOpening(finished(), pid, { zone: ZONE, inventory: { colors: [], items: [], balls: [] } }, claimed, 300);
    expect(closed).toBeGreaterThan(0);
    expect(state!.daily.bonus).toBe('opening');
    expect(decideQuestClaim({ profileId: pid, questId: BONUS, requestId: 'r', at: 300 }, { prior: null, holdsProfile: true, state, booked: false }).result).toEqual({ kind: 'claimed' });
  });
  it('is left open when the save did not claim it', () => {
    expect(snapshotClaims(collection(finished()), pid)).not.toContain(BONUS);
    expect(closeAtOpening(finished(), pid, { zone: ZONE, inventory: { colors: [], items: [], balls: [] } }, [], 300).state!.daily.bonus).toBeUndefined();
  });
});

describe('economy reconcile: the daily bonus', () => {
  it('counts a locally claimed bonus and labels its gold as a quest gap while the server shows it open', () => {
    const client = clientValuesOf(collection(claimQuest(finished(), BONUS, 300).state), pid)!;
    expect(client.claimedQuests).toEqual({ [BONUS]: 30 });
    const facts: ProfileFacts = {
      accountId: 'a', profileId: pid, client: { ...client, gold: 30, goldEarned: 30 }, rows: [], receipts: new Set(), quests: finished(),
      baseline: { gold: 0, xp: 0, inventory: client.inventory, goldEarned: 0, rewardLevel: client.rewardLevel, achClaims: {}, questReceipts: [], ledgerThrough: 0, takenAt: 0 },
    };
    expect(reconcileProfile(facts).find(r => r.field === 'gold')?.amounts).toEqual({ 'quest-gap': 30 });
  });
});
