import { expect, it } from 'vitest';
import { FRIEND_SEARCH_RESULTS_MAX, isFriendSearchReply, type BoardVisibility, type FriendSearchRow } from '@wobble/shared';
import type { AccountProof } from '../src/account-save-store';
import { DeletionPendingError } from '../src/deletion-store';
import { contractSuite } from './contract-guard';
import type { accountHarness } from './account-saves-contract';

// The player search (#3067) on memory (friends-store.test.ts) and PostgreSQL (friends.int.test.ts): who is found by which text.
type Harness = Awaited<ReturnType<typeof accountHarness>>;
interface Seat { proof: AccountProof; device: string; number: number; id: string }
interface Setup { visibility?: BoardVisibility; name?: string | null; requests?: boolean }

export function friendSearchContract(name: string, make: () => Promise<Harness>, publicIdOf: (f: Harness, accountId: string) => Promise<string | null>): void {
  contractSuite(`3067 ${name} friend search contract`, () => {
    let serial = 0;
    async function account(f: Harness, { visibility = 'public', name: shown = 'Vera', requests = true }: Setup = {}): Promise<Seat> {
      const now = f.proof.now(), key = `seat-${serial++}`;
      await f.auth.issue({ hash: `grant-${key}`, email: `${key}@example.com`, accountId: null, expiresAt: 10_000_000_000, requestHash: 'r' }, now);
      const { accountId } = (await f.auth.redeem(`grant-${key}`, { hash: `session-${key}`, csrfHash: 'csrf', now, idleMs: 10_000_000_000, absoluteMs: 20_000_000_000, requestHash: 'r' }))!;
      const proof = { accountId, sessionHash: `session-${key}`, now: () => f.proof.now() };
      const device = await f.store.createDevice(`device-${key}`);
      if (shown !== null) await f.store.boardEntries.publish(proof, device, { profileId: `prof-${key}`, name: shown, country: 'DE', chosen: false });
      await f.store.boardEntries.setVisibility(proof, device, visibility);
      if (!requests) await f.store.friends.setAllowRequests(accountId, false, now);
      return { proof, device, number: (await f.auth.ensureTag(accountId))!, id: (await publicIdOf(f, accountId))! };
    }
    const search = async (f: Harness, by: Seat, q: string): Promise<FriendSearchRow[]> => {
      const players = await f.store.friends.search(by.proof.accountId, q);
      expect(isFriendSearchReply({ players })).toBe(true);
      return players;
    };
    const names = async (f: Harness, by: Seat, q: string) => (await search(f, by, q)).map(r => r.player.name);
    const relate = {
      none: async () => {},
      outgoing: async (f: Harness, me: Seat, other: Seat) => { expect(await f.store.friends.send(me.proof.accountId, other.id, f.proof.now())).toBe('sent'); },
      incoming: async (f: Harness, me: Seat, other: Seat) => { expect(await f.store.friends.send(other.proof.accountId, me.id, f.proof.now())).toBe('sent'); },
      friend: async (f: Harness, me: Seat, other: Seat) => {
        await relate.outgoing(f, me, other);
        expect(await f.store.friends.accept(other.proof.accountId, me.id, f.proof.now())).toBe('ok');
      },
    };

    // The one table of "found": the target's setting, how it stands to the searcher, and which of the three texts finds it.
    const known = { name: true, number: true, both: true }, never = { name: false, number: false, both: false };
    const table: [label: string, setup: Setup & { off?: boolean }, relation: keyof typeof relate, found: typeof known][] = [
      ['Public', {}, 'none', known],
      ['Friends', { visibility: 'friends' }, 'none', { name: false, number: true, both: true }],
      ['Private', { visibility: 'private' }, 'none', { name: false, number: false, both: true }],
      ['no name', { name: null }, 'none', never],
      ['Public, requests off', { requests: false }, 'none', never],
      ['Friends, requests off', { visibility: 'friends', requests: false }, 'none', never],
      ['Private, requests off', { visibility: 'private', requests: false }, 'none', never],
      ['a friend', {}, 'friend', known],
      ['a Private friend with requests off', { visibility: 'private', off: true }, 'friend', known],
      ['my open request', {}, 'outgoing', known],
      ['my open request, then Private with requests off', { visibility: 'private', off: true }, 'outgoing', known],
      ['their open request', {}, 'incoming', known],
      ['their open request, Private with requests off', { visibility: 'private', off: true }, 'incoming', known],
    ];
    it.each(table)('%s: found by name, #number and Name#number as the table says', async (_label, { off, ...setup }, relation, found) => {
      const f = await make();
      const me = await account(f, { name: 'Searcher' }), target = await account(f, setup);
      await relate[relation](f, me, target);
      if (off) await f.store.friends.setAllowRequests(target.proof.accountId, false, f.proof.now());
      const row = [{ player: { publicId: target.id, name: 'Vera', country: 'DE', level: 1, look: null }, relation }];
      expect({ name: await search(f, me, 'Vera'), number: await search(f, me, `#${target.number}`), both: await search(f, me, `Vera#${target.number}`) })
        .toEqual({ name: found.name ? row : [], number: found.number ? row : [], both: found.both ? row : [] });
    });

    it('never finds the own account, nor one whose deletion is pending or done', async () => {
      const f = await make();
      const me = await account(f), pending = await account(f), gone = await account(f);
      const journal = { append: async () => {}, read: async () => [] };
      for (const s of [pending, gone]) expect(await f.auth.issueDeletion(`delete-${s.proof.accountId}`, s.proof, f.proof.now() + 1_000_000)).not.toBeNull();
      await expect(f.store.deletions.delete(pending.proof, `delete-${pending.proof.accountId}`, journal, { beforePurge: async () => { throw new Error('halt after fence'); } })).rejects.toBeInstanceOf(DeletionPendingError);
      await f.store.deletions.delete(gone.proof, `delete-${gone.proof.accountId}`, journal);
      for (const s of [me, pending, gone]) for (const q of ['Vera', `#${s.number}`, `Vera#${s.number}`]) expect(await search(f, me, q), q).toEqual([]);
    });

    it('a number counts only as a whole, and with a name the whole name must match', async () => {
      const f = await make();
      const me = await account(f, { name: 'Searcher' }), target = await account(f, { name: 'Vera Lux' }), hidden = await account(f, { name: 'Vera Lux', visibility: 'private' });
      const n = String(target.number);
      for (const q of [`#${n.slice(0, 3)}`, `#${n}0`, `#0${n}`, '#0', '#99999999999999999999', `Max#${n}`, `Vera#${n}`, `V#${hidden.number}`, `Vera#${hidden.number}`, `Lux#${hidden.number}`, n]) expect(await names(f, me, q), q).toEqual([]);
      for (const q of [`#${n}`, ` #${n} `, `vera lux#${n}`, `VERA LUX #${n}`]) expect(await names(f, me, q), q).toEqual(['Vera Lux']);
      expect(await names(f, me, `vera LUX#${hidden.number}`)).toEqual(['Vera Lux']);
    });

    it('a text that ends in # and digits is a plain name too, by the rules of a name', async () => {
      const f = await make();
      const me = await account(f, { name: 'Searcher' });
      for (const shown of ['Team #1', 'Player#2024', 'A#B#1234', 'Abcdefghijklm#1234']) {
        const open = await account(f, { name: shown }), friends = await account(f, { name: shown, visibility: 'friends' }), hidden = await account(f, { name: shown, visibility: 'private' });
        const ids = async (q: string) => (await search(f, me, q)).map(r => r.player.publicId);
        expect(await ids(shown), shown).toEqual([open.id]);
        expect(await ids(`${shown}#${hidden.number}`), `${shown} with its number`).toEqual(`${shown}#${hidden.number}`.length > 64 ? [] : [hidden.id]);
        expect(await ids(`${shown}#${friends.number}`)).toEqual([friends.id]);
        await relate.outgoing(f, me, hidden);
        expect((await ids(shown)).sort(), `${shown} with an open request`).toEqual([open.id, hidden.id].sort());
      }
    });

    it('with several # only the last one starts the number', async () => {
      const f = await make();
      const me = await account(f, { name: 'Searcher' }), target = await account(f, { name: 'A#B', visibility: 'private' });
      expect(await names(f, me, `a#b#${target.number}`)).toEqual(['A#B']);
      for (const q of [`A#${target.number}`, `B#${target.number}`, `A##${target.number}`, `A#B##${target.number}`, `#${target.number}#`, `##${target.number}`, 'A#B']) expect(await names(f, me, q), q).toEqual([]);
    });

    it('the player with the number comes before players whose name looks like it, each once', async () => {
      const f = await make();
      const me = await account(f, { name: 'Searcher' }), target = await account(f, { name: 'Kim' });
      const alike = await account(f, { name: `Kim#${target.number}` });
      expect((await search(f, me, `Kim#${target.number}`)).map(r => r.player.publicId)).toEqual([target.id, alike.id]);
      expect((await search(f, me, `kim#${target.number}#${alike.number}`)).map(r => r.player.publicId)).toEqual([alike.id]);
    });

    it('a name matches from its start first, then from the start of a later word, never inside a word', async () => {
      const f = await make();
      const me = await account(f, { name: 'Searcher' });
      for (const shown of ['Big Max', 'Maxine', 'Climax', 'max', 'Mia']) await account(f, { name: shown });
      expect(await names(f, me, 'MAX')).toEqual(['max', 'Maxine', 'Big Max']);
      expect(await names(f, me, 'm')).toEqual([]);
      expect(await names(f, me, '  ')).toEqual([]);
      expect(await names(f, me, 'big m')).toEqual(['Big Max']);
    });

    it('% and _ and \\ are normal letters', async () => {
      const f = await make();
      const me = await account(f, { name: 'Searcher' });
      for (const shown of ['100% Sam', 'a_b', 'axb', 'c\\d']) await account(f, { name: shown });
      expect(await names(f, me, '%%')).toEqual([]);
      expect(await names(f, me, '__')).toEqual([]);
      expect(await names(f, me, '100%')).toEqual(['100% Sam']);
      expect(await names(f, me, 'a_')).toEqual(['a_b']);
      expect(await names(f, me, 'c\\')).toEqual(['c\\d']);
    });

    it.each([
      ['Émile', 'éM'], ['Émile', 'e\u0301mi'], ['Jörg Äpfel', 'äP'], ['Иван', 'иВ'], ['ΟΔΟΣΣΑ', 'οδος'], ['ΟΔΟΣ', 'οδοσ'], ['龙王子', '龙王'], ['ปลาทอง', 'ปลา'], ['José', 'JOSÉ'], ['😀 Kim', '😀 k'],
    ])('finds %s by %s', async (shown, q) => {
      const f = await make();
      const me = await account(f, { name: 'Searcher' }), target = await account(f, { name: shown });
      expect(await names(f, me, q)).toEqual([shown]);
      expect(await names(f, me, `${shown.toLowerCase()}#${target.number}`)).toEqual([shown]);
    });

    it(`answers at most ${FRIEND_SEARCH_RESULTS_MAX} players, whole-start matches before later words`, async () => {
      const f = await make();
      const me = await account(f, { name: 'Searcher' });
      await account(f, { name: 'A Max' });
      for (let i = 0; i < FRIEND_SEARCH_RESULTS_MAX; i++) await account(f, { name: `Max ${String.fromCharCode(97 + i)}` });
      expect(await names(f, me, 'max')).toEqual(Array.from({ length: FRIEND_SEARCH_RESULTS_MAX }, (_, i) => `Max ${String.fromCharCode(97 + i)}`));
    });
  });
}
