import { describe, expect, it, vi } from 'vitest';
import { CANONICAL_VERSION, startResimulation, type CanonicalOutcome } from '@wobble/shared/match';
import type { MatchSubmission, MatchVerdict } from '@wobble/shared';
import { issuedRow, type CommitInput, type CommitResult, type MatchStore, type Outcome, type StoredTicket } from '../src/match-store';
import { DEFAULT_ENDINGS } from '../src/match-endings';
import { matchDigest } from '../src/match-digest';
import { VerifierBusyError, VerifierTimeoutError, type Verifier, type VerifyBudget } from '../src/match-verifier';
import { DECLARED, fixtureOf, request, submissionOf } from './match-http';
import { decodeFrames } from '../../../tests/fixtures/conformance/conformance';
import { submitLog } from '../src/match-submit';

const fx = fixtureOf('bot-hard-win');
const submission = submissionOf(fx);
const sim = startResimulation({ seed: fx.seed, initialFrame: fx.initialFrame ?? 0, rules: fx.rules }, decodeFrames(fx.frames).values());
const finished = sim.advance(1_000_000)!;
const proof = { accountId: 'owner', sessionHash: 'session', now: () => 1_000_000 };
const row = (mode: StoredTicket['mode'] = 'bot'): StoredTicket => issuedRow('owner', {
  id: 'ticket', ranked: false, profileId: null, declared: DECLARED, mode,
  rules: { ...request(fx).rules, mode, level: 1 }, seed: fx.seed, initialFrame: 0,
  version: CANONICAL_VERSION, issuedAt: 0, expiresAt: 2_000_000,
}, null);

function rig(options: { steps?: CommitResult[]; outcome?: CanonicalOutcome; ticket?: StoredTicket; failRun?: number; failure?: Error; body?: MatchSubmission; at?: number } = {}) {
  const calls: string[] = [], inputs: CommitInput[] = [], budgets: (VerifyBudget | undefined)[] = [];
  const steps: CommitResult[] = options.steps ?? [{ kind: 'digest' }, { kind: 'verify', ticket: options.ticket ?? row() }, { kind: 'verdict', verdict: { status: 'pending' } }];
  const store: Pick<MatchStore, 'commit'> = { commit: vi.fn<MatchStore['commit']>(async (_proof, _device, _id, input) => {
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
  const run = () => submitLog({ store, verifier, digest, endings: DEFAULT_ENDINGS, serverVersion: CANONICAL_VERSION },
    { proof, device: 'device', id: 'ticket', submission: options.body ?? submission, receipt: 'receipt', arrivedAt: options.at ?? 1_000_000 }, () => 1_000_001);
  return { run, inputs, calls, budgets, digest };
}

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
