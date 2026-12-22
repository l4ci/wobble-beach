import { describe, expect, it, vi } from 'vitest';
import type { MatchVerdict } from '@wobble/shared/protocol';
import { createFxState } from '../../../src/fx/state';
import { createAppState } from '../../../src/game/state';
import { seededRng } from '../../../src/sim/rng';
import { createLocalTickets, type SideProfiles } from '../../../src/app/local-tickets';
import { createServerEconomy } from '../../../src/app/server-economy';
import { endUnpaid, matchAwards } from '../../../src/app/settlement';
import type { Reply, TicketClient } from '../../../src/app/online/match-ticket';
import type { GameAwardView } from '../../../src/profile/economy';
import type { KeyValueStore } from '../../../src/storage/kv-repository';
import { failure } from './ticket-reply';

// #2788: "the server booked nothing for good" is one outcome. The player hears it once and the board takes its reward back,
// whether the server refused the log at once or only when the result queue sent it again.
const idle = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null };
const frames = [[idle, idle]] as [typeof idle, typeof idle][];
const tick = () => new Promise<void>(r => setTimeout(r, 0));
const card = (name: string) => ({ name, xp: 12, gold: 9 }) as GameAwardView;
/** `full`: the store refuses the result queue's document. */
const memory = (full = false): KeyValueStore => {
  const map = new Map<string, string>();
  return { get: k => map.get(k) ?? null, set: (k, v) => { if (full && v.includes('"entries"')) throw new Error('full'); map.set(k, v); }, remove: k => { map.delete(k); } };
};

const VOID = failure(409, 'ticket-void') as Reply<MatchVerdict>;
const REJECTED: Reply<MatchVerdict> = { ok: true, status: 422, body: { status: 'rejected', reason: 'checksum' } };
const BUSY = failure(503, 'busy') as Reply<MatchVerdict>;
/** The server took the log and settled it, but the body of its answer was cut off. */
const UNREAD = failure(200, 'bad-reply') as Reply<MatchVerdict>;
const ACCEPTED: Reply<MatchVerdict> = { ok: true, status: 200, body: { status: 'accepted', result: { ticketId: 't1', mode: 'bot', version: 'v1', winner: 0, ticks: 1, score: [15, 3], sets: [1, 0], setScores: [[15, 3]], smashes: [0, 0], playSeconds: 1, checksum: 7 } } };

/** A finished match of `profiles` on ticket t1 with its reward on the board; the server answers its log with `replies`, in order. */
async function finished(replies: Reply<MatchVerdict>[], opts: { profiles?: SideProfiles; live?: string[]; giveUp?: boolean; full?: boolean; shown?: { gold?: number }; expires?: boolean; before?: (r: { signIn(id: string): void; nextMatch(): void }) => void } = {}) {
  const profiles = opts.profiles ?? ['p0', null], live = opts.live ?? ['p0', 'p1'];
  const s = createAppState({ createFxState, rng: seededRng(5) }).session, notices: string[] = [];
  let account = 'acc-a', sends = 0, now = 0, gold = 0;
  const client = { usable: () => true, status: vi.fn(), submit: async () => replies[sends++] } as unknown as TicketClient;
  const server = createServerEconomy({
    kv: memory(opts.full), client, session: () => ({ accountId: account, csrfToken: 'csrf' }), online: () => true, newRequestId: () => 'req', now: () => now, schedule: () => undefined, changed: () => undefined,
    api: { usable: () => true, send: async (_route, o) => ({ kind: 'ok', status: 200, body: live.includes(o!.params!.profileId!) ? { live: true, gold, xp: 0, owned: [], revision: 0 } : { live: false } }) },
    notBooked: (ticketId, ids) => { endUnpaid(s, ticketId, side => ids.includes(profiles[side] ?? '')); notices.push(ticketId); },
  });
  for (const id of live) await server.economy.refresh(id);
  const tickets = createLocalTickets({
    client, now: () => 0, declared: () => { throw new Error('no claim'); }, account: () => account, log: { info: () => {}, warn: () => {} },
    unsent: { awards: () => matchAwards(s), queue: e => { server.queue.enqueue(e); } }, refused: (ticketId, ids) => { server.refused(ticketId, ids); },
  });
  gold = 9;   // what the server booked, seen by the next read of the economy
  tickets.restore('t1', { account: 'acc-a', profiles, expiresAt: 1_000 });
  s.matchIdentity = 1;
  tickets.ended({ id: 't1', frames, checksum: 7, ...(opts.giveUp ? { giveUp: { seat: 0 as const } } : {}) });
  s.lastAwards = [profiles[0] ? card('Ann') : null, profiles[1] ? card('Ben') : null];   // the game settles right after its log went out
  opts.before?.({ signIn: id => { account = id; }, nextMatch: () => { s.matchIdentity = 2; } });
  await tick(); await server.queue.drain(); await server.queue.drain();
  if (opts.expires) { now = 2_000; await server.queue.drain(); await tick(); }
  if (opts.shown) opts.shown.gold = server.economy.view('p0')?.gold;
  return { notices, sends, board: s.lastAwards.map(a => a?.name ?? null) };
}

describe('a local match the server never books (#2788)', () => {
  const answers = [['a refusal', VOID], ['a rejected log', REJECTED]] as const;

  it.each(answers)('AC-1, AC-2, AC-7: %s at the first send shows the notice once and takes the reward back', async (_name, reply) => {
    expect(await finished([reply])).toEqual({ notices: ['t1'], sends: 1, board: [null, null] });
  });

  it.each(answers)('AC-3: %s ends the same after a short network failure, through the queue', async (_name, reply) => {
    expect(await finished([BUSY, reply])).toEqual({ notices: ['t1'], sends: 2, board: [null, null] });
  });

  it('holds for two players on one device, and still for a give-up', async () => {
    expect(await finished([VOID], { profiles: ['p0', 'p1'] })).toEqual({ notices: ['t1'], sends: 1, board: [null, null] });
    expect(await finished([VOID], { profiles: [null, 'p1'] })).toEqual({ notices: ['t1'], sends: 1, board: [null, null] });
    expect(await finished([VOID], { giveUp: true })).toEqual({ notices: ['t1'], sends: 1, board: [null, null] });
  });

  it('keeps the reward of a side the client paid itself', async () => {
    expect(await finished([VOID], { profiles: ['p0', 'p1'], live: ['p1'] })).toEqual({ notices: ['t1'], sends: 1, board: ['Ann', null] });
  });

  it('AC-4: shows nothing without a live economy or once another account is signed in', async () => {
    expect(await finished([VOID], { live: [] })).toEqual({ notices: [], sends: 1, board: ['Ann', null] });
    expect(await finished([VOID], { before: r => { r.signIn('acc-b'); } })).toEqual({ notices: [], sends: 1, board: ['Ann', null] });
  });

  it.each([['a played match', false], ['a give-up', true]])('an answer that cannot be read is no refusal: %s keeps its reward, and the second send reads the booked verdict', async (_name, giveUp) => {
    const shown: { gold?: number } = {};
    expect(await finished([UNREAD, ACCEPTED], { giveUp, shown })).toEqual({ notices: [], sends: 2, board: ['Ann', null] });
    expect(shown.gold).toBe(9);
  });

  it('an answer that cannot be read, then a refusal: the second send is sure, so the notice comes', async () => {
    expect(await finished([UNREAD, VOID])).toEqual({ notices: ['t1'], sends: 2, board: [null, null] });
  });

  it.each([
    ['the ticket runs out before a send can be read', [UNREAD, UNREAD, UNREAD, UNREAD], { expires: true }],
    ['only the queue got an unreadable answer', [BUSY, UNREAD, BUSY, BUSY], { expires: true }],
    ['the queue cannot store the log and its one send stays unreadable', [UNREAD, UNREAD], { full: true }],
    ['the queue cannot store the log and its one send gets no answer', [UNREAD, BUSY], { full: true }],
  ])('without a sure answer it stays silent and reads the balance again: %s', async (_name, replies, opts) => {
    const shown: { gold?: number } = {};
    expect(await finished(replies, { ...opts, shown })).toEqual({ notices: [], sends: replies.length, board: ['Ann', null] });
    expect(shown.gold).toBe(9);
  });

  it('tells it over a newer match too, whose reward stays', async () => {
    expect(await finished([VOID], { before: r => { r.nextMatch(); } })).toEqual({ notices: ['t1'], sends: 1, board: ['Ann', null] });
  });
});
