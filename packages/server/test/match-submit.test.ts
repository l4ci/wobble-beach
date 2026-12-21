import { afterEach, describe, expect, it, vi } from 'vitest';
import { CANONICAL_VERSION, startResimulation, type CanonicalOutcome } from '@wobble/shared/match';
import { isMatchSubmission, type MatchSubmission, type MatchVerdict, type VerifiedResult } from '@wobble/shared';
import { issuedRow, type CommitInput, type CommitResult, type MatchStore, type Outcome, type StoredTicket } from '../src/match-store';
import { DEFAULT_ENDINGS } from '../src/match-endings';
import { matchDigest } from '../src/match-digest';
import { VerifierBusyError, VerifierTimeoutError, type Verifier, type VerifyBudget } from '../src/match-verifier';
import { DECLARED, fixtureOf, request, submissionOf } from './match-http';
import { decodeFrames } from '../../../tests/fixtures/conformance/conformance';
import { submitLog } from '../src/match-submit';
import type { RatingChange, RatingStore } from '../src/rating';

afterEach(() => { vi.restoreAllMocks(); });

const fx = fixtureOf('bot-hard-win');
const submission = submissionOf(fx);
const sim = startResimulation({ seed: fx.seed, initialFrame: fx.initialFrame ?? 0, rules: fx.rules }, decodeFrames(fx.frames).values());
const finished = sim.advance(1_000_000)!;
const proof = { accountId: 'owner', sessionHash: 'session', now: () => 1_000_000 };
const row = (mode: StoredTicket['mode'] = 'bot'): StoredTicket => ({ ...issuedRow('owner', {
  id: 'ticket', ranked: false, profileId: null, declared: DECLARED, mode,
  rules: { ...request(fx).rules, mode, level: 1 }, seed: fx.seed, initialFrame: 0,
  version: CANONICAL_VERSION, issuedAt: 0, expiresAt: 2_000_000,
}, null), startedAt: 0 });   // a local match counts from its start mark (#2706)

function rig(options: { steps?: CommitResult[]; outcome?: CanonicalOutcome; ticket?: StoredTicket; failRun?: number; failure?: Error; body?: MatchSubmission; at?: number; stored?: StoredTicket | null; rating?: RatingChange | null } = {}) {
  const calls: string[] = [], inputs: CommitInput[] = [], budgets: (VerifyBudget | undefined)[] = [];
  const steps: CommitResult[] = options.steps ?? [{ kind: 'digest' }, { kind: 'verify', ticket: options.ticket ?? row() }, { kind: 'verdict', verdict: { status: 'pending' } }];
  const read = vi.fn<MatchStore['read']>(async () => options.stored === undefined ? row() : options.stored);
  const change = vi.fn<RatingStore['change']>(async () => options.rating ?? null);
  const store: Pick<MatchStore, 'commit' | 'read'> = { read, commit: vi.fn<MatchStore['commit']>(async (_proof, _device, _id, input) => {
    calls.push(input.digest === null ? 'receipt' : input.outcome === null ? 'digest-commit' : 'outcome');
    inputs.push(input);
    return steps[inputs.length - 1]!;
  }) };
  let runs = 0;
  const verifier: Verifier = { async run(job, budget) {
    calls.push(++runs === 1 ? 'digest-run' : 'simulate-run'); budgets.push(budget);
    if (runs === options.failRun) throw options.failure;
    return job({ check() {}, resimulate: vi.fn(async () => options.outcome ?? finished) });
  } };
  const digest = vi.fn(async () => Buffer.alloc(32, 1)) as typeof matchDigest;
  const deps = { store, ratings: { change }, verifier, digest, endings: DEFAULT_ENDINGS, serverVersion: CANONICAL_VERSION };
  const run = () => submitLog(deps,
    { proof, device: 'device', id: 'ticket', submission: options.body ?? submission, receipt: 'receipt', arrivedAt: options.at ?? 1_000_000 }, () => 1_000_001);
  return { run, inputs, calls, budgets, digest, read, change };
}

/** The log of a local match that stops before a game over: the re-simulation finds no finish at the last frame. */
const stopped: CanonicalOutcome = { ...finished, finish: null };
const stoppedBody = (giveUp?: MatchSubmission['giveUp']): MatchSubmission => ({ ...submission, checksum: finished.checksum >>> 0, ...(giveUp ? { giveUp } : {}) });
const outcomeOf = async (mode: StoredTicket['mode'], giveUp: MatchSubmission['giveUp'] | undefined, outcome: CanonicalOutcome = stopped): Promise<Outcome | null | undefined> => {
  const r = rig({ outcome, ticket: row(mode), body: stoppedBody(giveUp) });
  await r.run();
  return r.inputs[2]?.outcome;
};

/** The stopped state with the score as given: a give-up is settled only once a point was played (maintainer decision on #2410). */
const stoppedAt = (score: [number, number], sets: [number, number] = [0, 0], setScores: [number, number][] = []): CanonicalOutcome =>
  ({ ...stopped, state: { ...stopped.state, score, sets, setScores } });

describe('a local give-up before the first point (#2410)', () => {
  it.each(['bot', 'tournament', '2p'] as const)('refuses a %s log with no point played as no-finish, as an abandoned log is refused: nothing to settle', async mode => {
    const seat = mode === 'bot' ? 0 : mode === '2p' ? null : 1;
    expect(await outcomeOf(mode, { seat }, stoppedAt([0, 0]))).toMatchObject({ ok: false, reason: 'no-finish' });
  });
  it.each([
    ['one point', [1, 0], [0, 0], []],
    ['one point for the other side', [0, 1], [0, 0], []],
    ['a finished set and 0:0 in the next', [0, 0], [1, 0], [[15, 11]]],
  ] as const)('settles a bot give-up with %s', async (_label, score, sets, setScores) => {
    const out = await outcomeOf('bot', { seat: 0 }, stoppedAt([score[0], score[1]], [sets[0], sets[1]], setScores.map(p => [p[0], p[1]] as [number, number])));
    expect(out).toMatchObject({ ok: true, result: { ending: 'giveup', giver: 0 } });
  });
});

describe('a local give-up (#2410)', () => {
  it('settles an unfinished bot log with seat 0 as a give-up: the bot wins, the end state is the last frame', async () => {
    const out = await outcomeOf('bot', { seat: 0 });
    expect(out).toMatchObject({ ok: true, result: { ending: 'giveup', giver: 0, winner: 1, ticks: stopped.ticks, checksum: finished.checksum >>> 0, mode: 'bot' } });
    expect(out && out.ok && out.result?.score).toEqual([stopped.state.score[0], stopped.state.score[1]]);
  });
  it('lets a tournament match end on either seat; the other seat wins', async () => {
    expect(await outcomeOf('tournament', { seat: 1 })).toMatchObject({ ok: true, result: { ending: 'giveup', giver: 1, winner: 0 } });
    expect(await outcomeOf('tournament', { seat: 0 })).toMatchObject({ ok: true, result: { ending: 'giveup', giver: 0, winner: 1 } });
  });
  it('settles two players on one device with no giver and no winner read (placeholder 0), with the idle sides', async () => {
    expect(await outcomeOf('2p', { seat: null })).toMatchObject({ ok: true, result: { ending: 'giveup', giver: null, winner: 0 }, idle: expect.any(Array) });
  });
  it.each([
    ['bot', { seat: 1 }], ['bot', { seat: null }], ['2p', { seat: 0 }], ['2p', { seat: 1 }], ['tournament', { seat: null }],
  ] as const)('refuses the flag on a %s ticket with seat %j as no-finish', async (mode, giveUp) => {
    expect(await outcomeOf(mode, giveUp)).toMatchObject({ ok: false, reason: 'no-finish' });
  });
  it('keeps an unfinished log without the flag as no-finish', async () => {
    expect(await outcomeOf('bot', undefined)).toMatchObject({ ok: false, reason: 'no-finish' });
  });
  it('settles a finished log as finished even with the flag', async () => {
    const r = rig({ ticket: row('bot'), body: { ...submission, giveUp: { seat: 0 } } });
    await r.run();
    const out = r.inputs[2]?.outcome;
    expect(out).toMatchObject({ ok: true, result: { winner: finished.finish!.winner } });
    expect(out && out.ok && out.result).not.toHaveProperty('ending');
  });
  it('still checks the length and the checksum of a give-up log', async () => {
    const r = rig({ outcome: stopped, ticket: row('bot'), body: { ...stoppedBody({ seat: 0 }), checksum: (finished.checksum ^ 1) >>> 0 } });
    await r.run();
    expect(r.inputs[2]?.outcome).toMatchObject({ ok: false, reason: 'checksum' });
  });
  it('the wire guard takes the flag with a seat of 0, 1 or null and nothing else', () => {
    for (const seat of [0, 1, null]) expect(isMatchSubmission({ ...submission, giveUp: { seat } })).toBe(true);
    expect(isMatchSubmission(submission)).toBe(true);
    for (const giveUp of [{ seat: 2 }, { seat: '0' }, {}, { seat: 0, extra: 1 }, null, 0]) expect(isMatchSubmission({ ...submission, giveUp })).toBe(false);
  });
});

describe('submitLog', () => {
  it('orders all three commits around two verifier runs and shares one compute budget', async () => {
    const r = rig();
    expect(await r.run()).toEqual({ kind: 'verdict', verdict: { status: 'pending' } });
    expect(r.calls).toEqual(['receipt', 'digest-run', 'digest-commit', 'simulate-run', 'outcome']);
    expect(r.budgets[0]).toEqual({ spentMs: 0 });
    expect(r.budgets[0]).toBe(r.budgets[1]);
    expect(r.inputs[0]).toMatchObject({ digest: null, outcome: null, receipt: 'receipt', arrivedAt: 1_000_000 });
    expect(r.inputs[2]?.outcome).toMatchObject({ ok: true, result: { ticketId: 'ticket', checksum: finished.checksum, ticks: finished.ticks } });
  });

  it.each<MatchVerdict>([{ status: 'pending' }, { status: 'rejected', reason: 'checksum' }])('returns repeat upload verdict without simulating: $status', async verdict => {
    const r = rig({ steps: [{ kind: 'digest' }, { kind: 'verdict', verdict }] });
    expect(await r.run()).toEqual({ kind: 'verdict', verdict });
    expect(r.calls).toEqual(['receipt', 'digest-run', 'digest-commit']);
  });

  it('returns a digest mismatch without a simulation or final commit', async () => {
    const r = rig({ steps: [{ kind: 'digest' }, { kind: 'used' }] });
    expect(await r.run()).toEqual({ kind: 'used' });
    expect(r.calls).toEqual(['receipt', 'digest-run', 'digest-commit']);
  });

  it.each([1, 2])('maps verifier busy and timeout at run %i without a final commit', async failRun => {
    for (const [failure, kind] of [[new VerifierBusyError(), 'busy'], [new VerifierTimeoutError(), 'timeout']] as const) {
      const r = rig({ failRun, failure });
      expect(await r.run()).toEqual({ kind });
      expect(r.inputs).toHaveLength(failRun);
    }
  });

  it('maps a missing online receipt marker to timeout before simulation', async () => {
    const r = rig({ ticket: row('online') });
    expect(await r.run()).toEqual({ kind: 'timeout' });
    expect(r.calls).toEqual(['receipt', 'digest-run', 'digest-commit']);
  });

  it.each([0, 1, 2])('maps receipt eviction at commit %i to timeout', async position => {
    const steps: CommitResult[] = [{ kind: 'digest' }, { kind: 'verify', ticket: row() }, { kind: 'verdict', verdict: { status: 'pending' } }];
    steps[position] = { kind: 'receipt-lost' };
    expect(await rig({ steps }).run()).toEqual({ kind: 'timeout' });
  });

  it.each([
    { reason: 'no-finish', finish: false, fast: true, trailing: true, wrongChecksum: true },
    { reason: 'too-fast', finish: true, fast: true, trailing: true, wrongChecksum: true },
    { reason: 'trailing-frames', finish: true, fast: false, trailing: true, wrongChecksum: true },
    { reason: 'checksum', finish: true, fast: false, trailing: false, wrongChecksum: true },
  ] as const)('judges $reason before every lower precedence reason', async c => {
    const body = { ...submission, checksum: c.wrongChecksum ? (finished.checksum ^ 1) >>> 0 : finished.checksum };
    const outcome = { ...finished, finish: c.finish ? finished.finish : null, ticks: c.trailing ? submission.length - 1 : submission.length };
    const r = rig({ outcome, body, at: c.fast ? 0 : 1_000_000 });
    await r.run();
    expect(r.inputs[2]?.outcome).toMatchObject({ ok: false, reason: c.reason, detail: { ticks: outcome.ticks, claimed: body.checksum, computed: finished.checksum >>> 0 } } satisfies Outcome);
  });

  it.each(['not-found', 'unjoined', 'used', 'expired'] as const)('answers cheap %s without expanding the log', async kind => {
    const r = rig({ steps: [{ kind }] });
    expect(await r.run()).toEqual({ kind });
    expect(r.calls).toEqual(['receipt']);
    expect(r.digest).not.toHaveBeenCalled();
  });

  it('preserves void reasons without expanding the log', async () => {
    const result = { kind: 'void' as const, reason: 'version' as const };
    const r = rig({ steps: [result] });
    expect(await r.run()).toEqual(result);
    expect(r.calls).toEqual(['receipt']);
  });

  it('uses the submitting online seat’s locked receipt time, even after the clock advances', async () => {
    const ticket = row('online');
    ticket.opponentAccountId = proof.accountId;
    ticket.accountId = 'other';
    ticket.received = [[], [{ id: 'receipt', at: 0, length: submission.length }]];
    const r = rig({ ticket });
    await r.run();
    expect(r.inputs[2]?.outcome).toMatchObject({ ok: false, reason: 'too-fast' });
  });

  it('keeps an unfinished online log as evidence stamped with its locked receipt', async () => {
    const ticket = row('online');
    ticket.received[0] = [{ id: 'receipt', at: 900_000, length: submission.length }];
    const r = rig({ ticket, outcome: { ...finished, finish: null } });
    await r.run();
    expect(r.inputs[2]?.outcome).toMatchObject({ ok: true, result: null, end: { at: 900_000, length: submission.length, finished: false, checksum: finished.checksum >>> 0 } });
  });

  it.each([0, 1, 2])('refuses an impossible repeated step at commit %i', async position => {
    const steps: CommitResult[] = [{ kind: 'digest' }, { kind: 'verify', ticket: row() }, { kind: 'verdict', verdict: { status: 'pending' } }];
    steps[position] = position === 0 ? { kind: 'verify', ticket: row() } : { kind: 'digest' };
    await expect(rig({ steps }).run()).rejects.toThrow('commit asked for the same step twice');
  });

  it('propagates unexpected verifier failures', async () => {
    const failure = new Error('infrastructure');
    await expect(rig({ failRun: 1, failure }).run()).rejects.toBe(failure);
  });
});


describe('submitLog: finished verdict', () => {
  const result: VerifiedResult = {
    ticketId: 'ticket', mode: 'online', version: CANONICAL_VERSION, winner: 0, score: [15, 3], sets: [1, 0],
    setScores: [[15, 3]], smashes: [0, 0], ticks: 100, playSeconds: 10, checksum: 1,
  };
  const accepted: MatchVerdict = { status: 'accepted', result };

  it.each([
    { change: { kind: 'rated', before: 1000, after: 1020, games: 1 }, rating: { kind: 'rated', before: null, after: 1020, games: 1, provisional: true } },
    { change: { kind: 'rated', before: 1020, after: 1038, games: 2 }, rating: { kind: 'rated', before: 1020, after: 1038, games: 2, provisional: true } },
    { change: { kind: 'rated', before: 1100, after: 1108, games: 10 }, rating: { kind: 'rated', before: 1100, after: 1108, games: 10, provisional: false } },
    { change: { kind: 'unrated' }, rating: { kind: 'unrated' } },
  ] satisfies { change: RatingChange; rating: unknown }[])('returns the accepted verdict with the submitting seat’s stored rating: $rating', async c => {
    const r = rig({ steps: [{ kind: 'verdict', verdict: accepted }], stored: { ...row('online'), ranked: true }, rating: c.change });
    expect(await r.run()).toEqual({ kind: 'verdict', verdict: { ...accepted, rating: c.rating } });
    expect(r.read).toHaveBeenCalledExactlyOnceWith(proof, 'device', 'ticket');
    expect(r.change).toHaveBeenCalledExactlyOnceWith(proof, 'device', 'ticket');
  });

  it.each([null, { ...row(), ranked: false }, { ...row('online'), ranked: true }])('omits a rating for a missing ticket, unranked ticket or absent step: %j', async stored => {
    const r = rig({ steps: [{ kind: 'verdict', verdict: accepted }], stored });
    expect(await r.run()).toEqual({ kind: 'verdict', verdict: accepted });
    expect(r.change).toHaveBeenCalledTimes(stored?.ranked ? 1 : 0);
  });

  it.each([0, 1] as const)('logs a rejected submission for seat %i before returning the verdict', async seat => {
    const log = vi.spyOn(console, 'info').mockImplementation(() => {});
    const verdict: MatchVerdict = { status: 'rejected', reason: 'checksum' };
    const stored = { ...row('online'), accountId: seat === 0 ? proof.accountId : 'other', opponentAccountId: seat === 1 ? proof.accountId : 'other' };
    const r = rig({ steps: [{ kind: 'verdict', verdict }], stored });
    expect(await r.run()).toEqual({ kind: 'verdict', verdict });
    expect(log).toHaveBeenCalledExactlyOnceWith(JSON.stringify({ event: 'result-rejected', ticket: 'ticket', seat, reason: 'checksum' }));
    expect(r.change).not.toHaveBeenCalled();
  });

  it('keeps a rejected verdict if the ticket disappeared and emits no seat log', async () => {
    const log = vi.spyOn(console, 'info').mockImplementation(() => {});
    const verdict: MatchVerdict = { status: 'rejected', reason: 'no-finish' };
    const r = rig({ steps: [{ kind: 'verdict', verdict }], stored: null });
    expect(await r.run()).toEqual({ kind: 'verdict', verdict });
    expect(log).not.toHaveBeenCalled();
  });

  it.each(['ticket', 'rating'] as const)('propagates a failed %s read instead of returning an incomplete verdict', async source => {
    const r = rig({ steps: [{ kind: 'verdict', verdict: accepted }], stored: { ...row('online'), ranked: true } });
    const failure = new VerifierTimeoutError();
    (source === 'ticket' ? r.read : r.change).mockRejectedValue(failure);
    await expect(r.run()).rejects.toBe(failure);
  });

  it('does not read the ticket or its rating for a pending verdict', async () => {
    const r = rig();
    expect(await r.run()).toEqual({ kind: 'verdict', verdict: { status: 'pending' } });
    expect(r.read).not.toHaveBeenCalled();
    expect(r.change).not.toHaveBeenCalled();
  });
});
