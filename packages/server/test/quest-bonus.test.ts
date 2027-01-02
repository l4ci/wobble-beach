import { afterEach, describe, expect, it } from 'vitest';
import { ROUTES } from '@wobble/shared/protocol';
import type { QuestState } from '../../../src/config/quests';
import { claimQuest } from '../../../src/profile/quest-model';
import { memoryWorld } from '../src/memory-world';
import { clientValuesOf, reconcileProfile, type ProfileFacts } from '../src/economy-reconcile';
import { closeAtOpening, decideQuestClaim, snapshotClaims } from '../src/quest-ledger';
import { accountHarness, harnessHttp } from './account-saves-contract';
import { ZONE, profileBody, questClient, statsBody } from './quest-fixtures';
import { DAY_MATCHES, dayMatches, dayProfiles, input, limits, ok, ticket, weekMatches, weekProfiles, weekTicket, WEEK_MATCHES, withDocs } from './quest-ledger-contract';

// The bonus of the day (#3256) and of the week (#3320) outside the store contract: the HTTP route, the economy opening and the reconcile report.
const closers: (() => Promise<void>)[] = [];
afterEach(async () => { for (const close of closers.splice(0)) await close(); });

const LISTS = [
  { kind: 'daily', gold: 30, pid: dayProfiles()[0]!, key: '1970-01-01', matches: dayMatches, tickets: (pid: string) => DAY_MATCHES.map(id => ticket(id, 'bot', pid)) },
  { kind: 'weekly', gold: 200, pid: weekProfiles()[0]!, key: '1969-12-29', matches: weekMatches, tickets: (pid: string) => WEEK_MATCHES.map((id, n) => weekTicket(id, n, pid)) },
] as const;

describe.each(LISTS)('the $kind bonus', ({ kind, gold, pid, key, matches, tickets }) => {
  const BONUS = `${pid}:${kind}:${key}:Z`;
  const finished = (): QuestState => questClient.settleAll(pid, matches()).state;
  const collection = (quests: QuestState) => [
    { key: `profile:${pid}` as const, body: profileBody(pid), updatedAt: 1 },
    { key: `stats:${pid}` as const, body: { ...(statsBody(pid, ZONE) as object), quests }, updatedAt: 1 },
  ];

  describe('quest claim route', () => {
    it('books slot Z once, answers a repeat and refuses another request', async () => {
      const { store, auth } = memoryWorld(), f = await accountHarness(store, auth);
      await withDocs(f, f.proof, f.device, pid);
      for (const [n, t] of tickets(pid).entries()) {
        await f.store.matches.issue(f.proof, f.device, t, limits);
        await f.store.matches.commit(f.proof, f.device, t.id, input(n + 1, ok(t.id)));
      }
      const { app, headers } = await harnessHttp(f);
      closers.push(() => app.close());
      const post = (requestId: string) => app.inject({ method: 'POST', url: ROUTES.questClaim.path, headers, payload: JSON.stringify({ profileId: pid, questId: BONUS, requestId }) });
      const reply = { requestId: 'z1', profileId: pid, questId: BONUS, gold };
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
      expect(state![kind].bonus).toBe('opening');
      expect(decideQuestClaim({ profileId: pid, questId: BONUS, requestId: 'r', at: 300 }, { prior: null, holdsProfile: true, state, booked: false }).result).toEqual({ kind: 'claimed' });
    });
    it('is left open when the save did not claim it', () => {
      expect(snapshotClaims(collection(finished()), pid)).not.toContain(BONUS);
      expect(closeAtOpening(finished(), pid, { zone: ZONE, inventory: { colors: [], items: [], balls: [] } }, [], 300).state![kind].bonus).toBeUndefined();
    });
  });

  describe('economy reconcile', () => {
    it('counts a locally claimed bonus and labels its gold as a quest gap while the server shows it open', () => {
      const client = clientValuesOf(collection(claimQuest(finished(), BONUS, 300).state), pid)!;
      expect(client.claimedQuests).toEqual({ [BONUS]: gold });
      const facts: ProfileFacts = {
        accountId: 'a', profileId: pid, client: { ...client, gold, goldEarned: gold }, rows: [], receipts: new Set(), quests: finished(),
        baseline: { gold: 0, xp: 0, inventory: client.inventory, goldEarned: 0, rewardLevel: client.rewardLevel, achClaims: {}, questReceipts: [], ledgerThrough: 0, takenAt: 0 },
      };
      expect(reconcileProfile(facts).find(r => r.field === 'gold')?.amounts).toEqual({ 'quest-gap': gold });
    });
    it('is no difference once the ledger booked it', () => {
      const client = clientValuesOf(collection(claimQuest(finished(), BONUS, 300).state), pid)!;
      const facts: ProfileFacts = {
        accountId: 'a', profileId: pid, client: { ...client, gold, goldEarned: gold }, receipts: new Set([`quest:${BONUS}`]), quests: claimQuest(finished(), BONUS, 300).state,
        rows: [{ source: 'quest', gold, xp: 0, itemId: null, requestId: 'r' }],
        baseline: { gold: 0, xp: 0, inventory: client.inventory, goldEarned: 0, rewardLevel: client.rewardLevel, achClaims: {}, questReceipts: [], ledgerThrough: 0, takenAt: 0 },
      };
      expect(reconcileProfile(facts)).toEqual([]);
    });
  });
});
