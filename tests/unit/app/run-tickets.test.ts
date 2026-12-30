import { describe, expect, it, vi } from 'vitest';
import type { MatchTicket, MatchTicketRequest, MatchVerdict } from '@wobble/shared/protocol';
import { createLocalTickets, type LocalTickets, type UnsentLocal } from '../../../src/app/local-tickets';
import type { Reply, TicketClient } from '../../../src/app/online/match-ticket';
import { matchAwards } from '../../../src/app/settlement';
import { createFxState } from '../../../src/fx/state';
import { runRivalAt } from '../../../src/game/run';
import { selectRunMatch } from '../../../src/game/run-match';
import { createAppState } from '../../../src/game/state';
import { seededRng } from '../../../src/sim/rng';
import { marks } from './ticket-reply';

// A match of a Bonus Run on its ticket (#3118): the request names the run, and the log is stored before it is sent.
const DECLARED = { loadout: { skin: 'plain', parts: [], color: 'Blau', ball: 'standard' }, questPeriod: { daily: '2026-12-29', weekly: '2026-12-28' } };
const FRAMES = [[{ left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null }, { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null }]] as never;

function rig({ issue, takes = true, unknown, deadlineMs }: { issue?: () => Reply<MatchTicket> | Promise<Reply<MatchTicket>> | null; takes?: boolean; unknown?: () => boolean; deadlineMs?: number } = {}) {
  const session = createAppState({ rng: seededRng(1), createFxState }).session, requests: MatchTicketRequest[] = [];
  const submit = vi.fn(async (): Promise<Reply<MatchVerdict>> => ({ ok: false, status: 0, error: 'network', reason: null, retryAfterMs: null })), queue = vi.fn<(e: UnsentLocal) => void>();
  const client = {
    usable: () => true, join: vi.fn(), rankedPass: vi.fn(), checkpoint: vi.fn(), status: vi.fn(), publicId: vi.fn(), bracket: vi.fn(), register: vi.fn(), ...marks(), submit,
    issue: async (req: MatchTicketRequest): Promise<Reply<MatchTicket>> => {
      requests.push(req);
      return await issue?.() ?? { ok: true, status: 201, body: { id: `t${requests.length}`, side: 0, mode: 'bot', initialFrame: req.initialFrame!, version: req.version, expiresAt: 9e12, declared: req.declared,
        rules: { ...req.rules, level: req.level!, ...(req.personality ? { personality: req.personality } : {}) } } };
    },
  } as unknown as TicketClient;
  const tickets = createLocalTickets({ client, ...(deadlineMs === undefined ? {} : { deadlineMs }), now: () => 0, declared: () => DECLARED, account: () => (unknown?.() ? null : 'acc'), sessionUnknown: () => unknown?.() ?? false, log: { info: () => {}, warn: () => {} }, unsent: { awards: () => matchAwards(session), queue, takes: () => takes } });
  const play = (seed: number, step: number, picks: string[] = []) => {
    const rival = runRivalAt(seed, step, 'Blau');
    selectRunMatch(session, { seed, rules: { v: 1, step, picks, arena: rival.arena }, rival });
  };
  return { session, tickets, requests, submit, queue, play };
}
async function begin(r: ReturnType<typeof rig>) {
  const answer = r.tickets.start(r.session, side => (side === 0 ? 'p1' : null), () => true);
  if (answer.kind !== 'wait') return answer;
  await answer.until;
  return answer.resume();
}

describe('#3118 the ticket of a run match', () => {
  it('names the run it belongs to, and no other match does', async () => {
    const r = rig();
    r.play(41, 1);
    expect(await begin(r)).toMatchObject({ ticket: { id: 't1' } });
    expect(r.requests[0]).toMatchObject({ runSeed: 41, rules: { run: { step: 1 } } });
    r.session.matchVariant = null;
    await begin(r);
    expect(r.requests.at(-1)).not.toHaveProperty('runSeed');
  });
  it('does not play a match of one run on the ticket of another', async () => {
    const r = rig();
    r.play(41, 1);
    const first = r.tickets.start(r.session, side => (side === 0 ? 'p1' : null), () => true);
    if (first.kind === 'wait') await first.until;
    r.play(42, 1);
    await begin(r);
    expect(r.requests.map(q => q.runSeed)).toContain(42);
  });
  it.each<[string, string | null, number | null]>([['the match it goes on from', '3', 3], ['the end of the run', null, null]])('hands on a refused place with %s', async (_name, reason, from) => {
    const r = rig({ issue: () => ({ ok: false, status: 409, error: 'run-order', reason, retryAfterMs: null }) });
    r.play(41, 1);
    expect(await begin(r)).toMatchObject({ blocked: true, refusal: 'run-order', runFrom: from });
  });
  it('keeps the refusal of one run away from the next run while its own answer is on the way (#3093)', async () => {
    let answer: Reply<MatchTicket> | Promise<Reply<MatchTicket>> = { ok: false, status: 409, error: 'run-order', reason: '1', retryAfterMs: null };
    const r = rig({ issue: () => answer, deadlineMs: 40 });
    r.play(41, 4, ['feet', 'jump', 'hit']);
    expect(await begin(r)).toMatchObject({ refusal: 'run-order', runFrom: 1 });
    answer = new Promise(() => {});
    r.play(42, 3, ['feet', 'jump']);
    // The first start of the new run is cancelled, so the second one asks only after that request and has less time for its own.
    const left = r.tickets.start(r.session, side => (side === 0 ? 'p1' : null), () => true);
    expect(left.kind).toBe('wait');
    await new Promise(resolve => { setTimeout(resolve, 20); });
    if (left.kind === 'wait') left.cancel?.();
    const next = await begin(r);
    expect(next).toMatchObject({ blocked: true, ticket: null });
    expect(next).not.toHaveProperty('runFrom');
    expect(next).not.toMatchObject({ refusal: 'run-order' });
  });

  const down = (status: number, error: string): Reply<MatchTicket> => ({ ok: false, status, error, reason: null, retryAfterMs: null });
  it.each<[string, number, string]>([['no connection', 0, 'network'], ['a request without an answer', 408, 'timeout'], ['an unavailable server', 503, 'unavailable']])('waits with %s, and the next press asks again', async (_name, status, error) => {
    let up = false;
    const r = rig({ issue: () => (up ? null : down(status, error)) });
    r.play(41, 1);
    expect(await begin(r)).toMatchObject({ ticket: null, unpaid: false, blocked: true, runWaits: true });
    expect(await begin(r)).toMatchObject({ blocked: true, runWaits: true });
    expect(r.requests).toHaveLength(2);
    up = true;
    expect(await begin(r)).toMatchObject({ ticket: { id: 't3' }, unpaid: false });
  });
  it('waits for the repeat of the Second Chance as for any other match', async () => {
    const r = rig({ issue: () => down(0, 'network') });
    r.play(41, 4, ['feet', 'jump', 'second']);
    expect(await begin(r)).toMatchObject({ blocked: true, runWaits: true });
  });
  it('keeps the pause a busy server asks for', async () => {
    const r = rig({ issue: () => ({ ok: false, status: 429, error: 'too-many-tickets', reason: null, retryAfterMs: 9000 }) });
    r.play(41, 1);
    expect(await begin(r)).toMatchObject({ blocked: true, retryInMs: 9000 });
    const again = await begin(r);
    expect(again).toMatchObject({ blocked: true, retryInMs: 9000 });
    expect(again).not.toHaveProperty('runWaits');
    expect(r.requests).toHaveLength(1);
  });
  it('waits while the account of the device is not known yet, then starts', async () => {
    let unknown = true;
    const r = rig({ unknown: () => unknown });
    r.play(41, 1);
    expect(await begin(r)).toMatchObject({ blocked: true, runWaits: true });
    unknown = false;
    expect(await begin(r)).toMatchObject({ ticket: { id: 't1' } });
  });
  it('starts for a guest, and leaves a normal bot match without a connection as it was', async () => {
    const r = rig({ issue: () => down(0, 'network') });
    r.play(41, 1);
    expect(r.tickets.start(r.session, () => null, () => false)).toMatchObject({ kind: 'now', ticket: null, unpaid: false });
    r.session.matchVariant = null;
    const bot = await begin(r);
    expect(bot).toMatchObject({ ticket: null, unpaid: true });
    expect(bot).not.toHaveProperty('blocked');
  });

  const end = (t: LocalTickets, id: string) => { t.ended({ id, frames: FRAMES, checksum: 7 }); };
  it('stores the log at once and sends it from there', async () => {
    const r = rig();
    r.play(41, 1); await begin(r);
    end(r.tickets, 't1');
    expect(r.queue).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ ticketId: 't1', accountId: 'acc', participants: [expect.objectContaining({ profileId: 'p1' })] }));
    await Promise.resolve();
    expect(r.submit).not.toHaveBeenCalled();
  });
  it('stores the log of a match that was continued after a reload', () => {
    const r = rig();
    r.tickets.restore('t9', { account: 'acc', profiles: ['p1', null], expiresAt: 9e12, run: true });
    end(r.tickets, 't9');
    expect(r.queue).toHaveBeenCalledOnce();
  });
  it('sends it directly where the queue takes nothing', async () => {
    const r = rig({ takes: false });
    r.play(41, 1); await begin(r);
    end(r.tickets, 't1');
    await vi.waitFor(() => { expect(r.submit).toHaveBeenCalledOnce(); });
  });
});
