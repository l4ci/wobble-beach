import { describe, expect, it } from 'vitest';
import { readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { aggregateHistory, driftSummaryLines, failedCommand, historyRecord, historyReportLines, parseDrift, parseHistory, parseStepLog, stripAnsi } from '../../../scripts/gate-lib.mjs';
import { appendHistory, gitIdentity, historyPath } from '../../../scripts/gate-history-file.mjs';

const fx = (name: string) => readFileSync(new URL(`../../fixtures/gate-history/${name}`, import.meta.url), 'utf8');

describe('stripAnsi', () => {
  it('removes colour codes', () => {
    expect(stripAnsi('\x1b[31m  1) [desktop]\x1b[39m\x1b[2m x\x1b[22m')).toBe('  1) [desktop] x');
  });
});

// The fixtures are real output of small failing tests run through Playwright, Vitest, node --test and ESLint.
describe('parseStepLog', () => {
  it('reads Playwright failed and flaky tests from the final lists, normalised without column, retry or rule', () => {
    const r = parseStepLog(fx('playwright-failed.txt'), 1);
    expect(r.failed).toEqual(['desktop › tmpfx/q.spec.ts:3 › boom happens @desktop', 'mobile › tmpfx/q.spec.ts:6 › mobile boom @mobile']);
    expect(r.flaky).toEqual(['mobile › tmpfx/q.spec.ts:5 › flaky one @mobile']);
    expect(r.counts).toEqual({ passed: 1, failed: 2, flaky: 1, skipped: 0 });
  });

  it('falls back to the numbered failure headings when the final list is missing (interrupted run)', () => {
    const log = fx('playwright-failed.txt').split('\n').filter(l => !/^\s+\[(desktop|mobile)\] › .*─/.test(stripAnsi(l)) || /^\s+\d\)/.test(stripAnsi(l))).join('\n');
    const r = parseStepLog(log.replace(/\x1b\[\d+m {2}\d failed\x1b\[\d+m\n/, ''), 1);
    expect(r.failed).toContain('desktop › tmpfx/q.spec.ts:3 › boom happens @desktop');
  });

  it('names a failed Vitest test without its project label', () => {
    const r = parseStepLog(' FAIL  |deploy| tests/unit/deploy/a.test.ts > runs > once\n', 1);
    expect(r.failed).toEqual(['tests/unit/deploy/a.test.ts > runs > once']);
  });

  it('reads Vitest failures as file > suite > name, once each, and the Tests counts', () => {
    const r = parseStepLog(fx('vitest-failed.txt'), 1);
    expect(r.failed).toEqual(['tests/unit/tmp-gate-fixture.test.ts > suite a > does b', 'tests/unit/tmp-gate-fixture.test.ts > suite c > does d']);
    expect(r.counts).toEqual({ passed: 1, failed: 2, flaky: 0, skipped: 0 });
  });

  it('reads node --test failures from the failing tests section', () => {
    const r = parseStepLog(fx('node-test-failed.txt'), 1);
    expect(r.failed).toEqual(['tmpfx/n.test.mjs > node fails']);
    expect(r.counts).toEqual({ passed: 1, failed: 1, flaky: 0, skipped: 0 });
  });

  it('reads node --test TAP output', () => {
    expect(parseStepLog('TAP version 13\nnot ok 1 - node fails\nok 2 - node ok\n', 1).failed).toEqual(['node:test > node fails']);
  });

  it('names the failing sub-command when the log has no test', () => {
    const r = parseStepLog(fx('check-lint-failed.txt'), 1);
    expect(r.failed).toEqual(['cmd: pnpm lint']);
    expect(r.counts).toBeNull();
    expect(failedCommand(fx('check-lint-failed.txt'))).toBe('pnpm lint');
  });

  it('falls back to a plain statement when nothing is known', () => {
    expect(parseStepLog('something broke\n', 1).failed).toEqual(['step failed, no test identified']);
  });

  it('reports no failures for a green log and sums counts over runners', () => {
    const log = '  5 passed (1s)\n     Tests  10 passed | 2 skipped (12)\nℹ pass 3\nℹ fail 0\nℹ skipped 1\n';
    expect(parseStepLog(log, 0)).toEqual({ counts: { passed: 18, failed: 0, flaky: 0, skipped: 3 }, failed: [], flaky: [] });
  });
});

describe('historyRecord', () => {
  it('names the tree, and the machine of a step that ran on the second one', () => {
    const group = { ok: true, code: 0, ms: 1000, log: '' };
    const record = historyRecord({ time: 't', sha: 's', tree: 'abc', branch: 'b', steps: ['visual'], groups: [{ ...group, name: 'visual' }, { ...group, name: 'visual-away', machine: 'box' }], wallMs: 1, changed: false, jobs: 1, load1: 0, cpus: 1 });
    expect(record.tree).toBe('abc');
    expect(record.results['visual-away']).toMatchObject({ machine: 'box', seconds: 1 });
    expect(record.results.visual).not.toHaveProperty('machine');
  });

  it('builds one record with per step exit, seconds, counts and failed ids', () => {
    const rec = historyRecord({
      time: '2026-11-20T10:00:00.000Z', sha: 'abc1234', branch: 'main', steps: ['check', 'assets'], wallMs: 61234, changed: true, jobs: 2, load1: 3.14159, cpus: 8,
      groups: [
        { name: 'check', ok: false, code: 1, ms: 4500, log: fx('check-lint-failed.txt') },
        { name: 'assets', ok: true, ms: 1000, log: 'ℹ pass 4\nℹ fail 0\n' },
      ],
    });
    expect(rec).toMatchObject({ ok: false, wallSeconds: 61.2, load1: 3.14, cpus: 8, changed: true, jobs: 2, sha: 'abc1234', branch: 'main' });
    expect(rec.results.check).toEqual({ exit: 1, seconds: 4.5, counts: null, failed: ['cmd: pnpm lint'], flaky: [] });
    expect(rec.results.assets).toMatchObject({ exit: 0, counts: { passed: 4, failed: 0, flaky: 0, skipped: 0 }, failed: [] });
  });
});

describe('a step that did not run', () => {
  it('stands in the record with its reason, makes it red, and the report counts it', () => {
    const rec = historyRecord({
      time: 't', sha: 's', branch: 'b', steps: ['check'], groups: [{ name: 'check', ok: true, ms: 1, log: '' }],
      notRun: new Map([['visual', 'needs build-dist, which failed']]), wallMs: 1, changed: false, jobs: 1, load1: 0, cpus: 1,
    });
    expect(rec).toMatchObject({ ok: false, notRun: { visual: 'needs build-dist, which failed' } });
    const report = aggregateHistory([rec]);
    expect(report).toMatchObject({ stepRed: {}, stepNotRun: { visual: 1 } });
    expect(historyReportLines(report)).toContain('runs without a step (not run): visual 1');
  });
});

describe('aggregateHistory', () => {
  const history = parseHistory(fx('history.jsonl'));

  it('skips torn lines', () => {
    expect(history).toHaveLength(5);
  });

  it('counts runs, red share, wall percentiles and red runs per step', () => {
    const r = aggregateHistory(history);
    expect(r).toMatchObject({ runs: 5, redRuns: 3, wallMedianSeconds: 200, wallP90Seconds: 400, stepRed: { visual: 2, check: 1 } });
    expect(r.redShare).toBeCloseTo(0.6);
  });

  it('ranks failed tests and flags a pass at the same sha as a flake signal', () => {
    const { tests } = aggregateHistory(history);
    expect(tests.map(t => [t.id, t.failedRuns, t.flakyRuns, t.alsoPassedAtSameSha])).toEqual([
      ['desktop › tests/visual/quests.spec.ts:176 › quest log @desktop', 2, 0, true],
      ['cmd: pnpm lint', 1, 0, false],
      ['desktop › tests/visual/menu.spec.ts:10 › menu @desktop', 0, 1, false],
    ]);
    expect(tests[0]).toMatchObject({ first: '2026-11-10T09:00:00.000Z', last: '2026-11-12T09:00:00.000Z', steps: ['visual'] });
  });

  it('filters by --since', () => {
    const r = aggregateHistory(history, { since: '2026-11-13' });
    expect(r.runs).toBe(2);
    expect(r.tests.map(t => t.failedRuns)).toEqual([1, 0]);
  });

  it('prints a text report', () => {
    const text = historyReportLines(aggregateHistory(history)).join('\n');
    expect(text).toContain('runs: 5; red: 3 (60.0%)');
    expect(text).toContain('median 200s, p90 400s');
    expect(text).toContain('visual 2, check 1');
    expect(text).toContain('2x  2026-11-10..2026-11-12  [same-sha pass]  desktop › tests/visual/quests.spec.ts:176 › quest log @desktop');
  });

  it('handles an empty history', () => {
    expect(aggregateHistory([])).toMatchObject({ runs: 0, redShare: 0, wallMedianSeconds: null, tests: [] });
  });
});

describe('history file', () => {
  it('prefers WB_GATE_HISTORY, then rota git tmp-dir, then the tree', () => {
    expect(historyPath('/repo', { WB_GATE_HISTORY: '/x/h.jsonl' })).toBe('/x/h.jsonl');
    expect(historyPath('/repo', {}, () => '/main/.rota/tmp/')).toBe('/main/.rota/tmp/gate-history.jsonl');
    expect(historyPath('/repo', {}, () => { throw new Error('no rota'); })).toBe('/repo/tests/visual/__out__/gate-history.jsonl');
  });

  it('reads sha and branch, with fallbacks', () => {
    expect(gitIdentity('/repo', (_c, a) => (a[0] === 'rev-parse' ? 'abc1234' : 'topic'))).toEqual({ sha: 'abc1234', tree: 'abc1234', branch: 'topic' });
    expect(gitIdentity('/repo', () => { throw new Error('x'); })).toEqual({ sha: 'unknown', tree: 'unknown', branch: 'detached' });
  });

  it('appends a line and returns a warning instead of throwing', () => {
    const dir = mkdtempSync(`${tmpdir()}/wb-gate-history-`);
    const rec = { time: 't', sha: 's', branch: 'b', steps: [], ok: true, wallSeconds: 1, changed: false, jobs: 1, load1: 0, cpus: 1, results: {} };
    expect(appendHistory(`${dir}/sub/h.jsonl`, rec)).toBeNull();
    expect(appendHistory(`${dir}/sub/h.jsonl`, rec)).toBeNull();
    expect(readFileSync(`${dir}/sub/h.jsonl`, 'utf8').trim().split('\n')).toHaveLength(2);
    expect(appendHistory(`${dir}/sub/h.jsonl/x`, rec)).toMatch(/^gate: could not write the history/);
  });
});

describe('drift', () => {
  const log = fx('visual-drift.txt');

  it('parses DRIFT lines through colour codes, once per scenario and project, and ignores the plain ratio lines', () => {
    expect(parseDrift(log)).toEqual([
      { scenario: 'setup-2p-desktop', project: 'desktop', ratio: 0.000412, cluster: 173, x: 40, y: 200 },
      { scenario: 'news-badge', project: 'mobile', ratio: 0.000003, cluster: 4, x: 301, y: 12 },
    ]);
    expect(parseDrift('main-menu @desktop: ratio 0.000000 cluster 0 at 0,0\n')).toEqual([]);
  });

  it('summarises with a count, one line each and a cap', () => {
    expect(driftSummaryLines([])).toEqual([]);
    const lines = driftSummaryLines(parseDrift(log));
    expect(lines[0]).toBe('drift: 2 compares above 2 pixels, passed (renew in the round-end batch)');
    expect(lines[1]).toBe('  setup-2p-desktop @desktop: cluster 173 at 40,200, ratio 0.000412');
    const many = Array.from({ length: 25 }, (_, i) => ({ scenario: `s${i}`, project: 'desktop', ratio: 0, cluster: 3, x: 0, y: 0 }));
    const capped = driftSummaryLines(many, 20);
    expect(capped).toHaveLength(1 + 20 + 1);
    expect(capped.at(-1)).toBe('  and 5 more');
  });

  it('records the drift of a run in its history line', () => {
    const rec = historyRecord({
      time: '2026-11-20T10:00:00.000Z', sha: 'abc1234', branch: 'main', steps: ['visual'], wallMs: 1000, changed: false, jobs: 2, load1: 1, cpus: 8,
      groups: [{ name: 'visual', ok: true, ms: 900, log }],
    });
    expect(rec.ok).toBe(true);
    expect(rec.drift).toEqual([{ scenario: 'setup-2p-desktop', project: 'desktop', cluster: 173 }, { scenario: 'news-badge', project: 'mobile', cluster: 4 }]);
  });

  it('aggregates drift with first..last seen, oldest first (ties by name), and still reads lines without the field', () => {
    const records = [...parseHistory(fx('history.jsonl')), ...parseHistory(fx('history-drift.jsonl'))];
    const report = aggregateHistory(records);
    expect(report.drift).toEqual([
      { id: 'news-badge @mobile', runs: 1, first: '2026-11-19T09:00:00.000Z', last: '2026-11-19T09:00:00.000Z', maxCluster: 4, lastCluster: 4 },
      { id: 'setup-2p-desktop @desktop', runs: 2, first: '2026-11-19T09:00:00.000Z', last: '2026-11-20T09:00:00.000Z', maxCluster: 180, lastCluster: 180 },
    ]);
    expect(aggregateHistory(parseHistory(fx('history.jsonl'))).drift).toEqual([]);
    expect(aggregateHistory(records, { since: '2026-11-20' }).drift.map(d => d.id)).toEqual(['setup-2p-desktop @desktop']);
  });

  it('prints a drift section in the text report', () => {
    const text = historyReportLines(aggregateHistory(parseHistory(fx('history-drift.jsonl')))).join('\n');
    expect(text).toContain('drift (compares above 2 pixels that passed');
    expect(text).toContain('2x  2026-11-19..2026-11-20  cluster 180  setup-2p-desktop @desktop');
    expect(historyReportLines(aggregateHistory([])).join('\n')).toMatch(/drift .*\n  none$/);
  });
});
