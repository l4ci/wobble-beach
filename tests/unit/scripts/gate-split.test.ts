import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { GATE_STEPS, gateGroups, serialOrder } from '../../../scripts/gate-lib.mjs';
import { LOCAL_ONLY, REMOTE_PROJECTS, coverageProblems, parseRecord, remoteJob, splitTests, testListText, twoMachineGroups } from '../../../scripts/gate-split.mjs';

const t = (id: string, project: string, file: string, ...titles: string[]) => ({ id, project, file, titles });
const root = new URL('../../../', import.meta.url);

describe('splitTests', () => {
  it('keeps Safari on this machine and sends Chromium tests to the second one', () => {
    const safari = t('1', 'webkit', 'home-fit.spec.ts', 'fits');
    const phone = t('2', 'webkit-mobile', 'home-fit.spec.ts', 'fits');
    const desktop = t('3', 'desktop', 'home-fit.spec.ts', 'fits');
    expect(splitTests('visual', [safari, phone, desktop])).toEqual({ local: [safari, phone], remote: [desktop] });
  });

  it('keeps the tests that compare pixels here, by file or by title', () => {
    const picture = t('1', 'desktop', 'compare.spec.ts', 'menu @desktop');
    const chips = t('2', 'chromium', 'icon-adapters.spec.ts', 'device chip boxes retain height and normalize former emoji advances');
    const other = t('3', 'chromium', 'icon-adapters.spec.ts', 'another test');
    expect(splitTests('visual', [picture])).toEqual({ local: [picture], remote: [] });
    expect(splitTests('ui-library', [chips, other])).toEqual({ local: [chips], remote: [other] });
  });

  it('keeps the font test here that skips on a machine without Arial', () => {
    const font = t('1', 'chromium', 'font-fallback.spec.ts', 'the metric-matched fallback faces keep the width and line height of the web fonts');
    expect(splitTests('ui-library', [font])).toEqual({ local: [font], remote: [] });
  });

  it('puts a test of an unknown project on this machine', () => {
    const odd = t('1', 'firefox', 'home-fit.spec.ts', 'fits');
    expect(splitTests('visual', [odd])).toEqual({ local: [odd], remote: [] });
  });
});

describe('LOCAL_ONLY', () => {
  it('names existing spec files and titles, each with a reason', () => {
    for (const entry of LOCAL_ONLY) {
      const text = readFileSync(new URL(`tests/${entry.suite}/${entry.file}`, root), 'utf8');
      if (entry.title) expect(text, `${entry.file}: ${entry.title}`).toContain(entry.title);
      expect(entry.why.length).toBeGreaterThan(10);
    }
  });

  it('holds every spec that reads the reference pictures', () => {
    const readers = ['visual', 'ui-library', 'engines', 'accounts'].flatMap(suite => readdirSync(new URL(`tests/${suite}/`, root))
      .filter(f => f.endsWith('.spec.ts') && /__refs__|toHaveScreenshot|toMatchSnapshot|expectMatchesRef/.test(readFileSync(new URL(`tests/${suite}/${f}`, root), 'utf8')))
      .map(file => ({ suite, file })));
    expect(readers).toContainEqual({ suite: 'visual', file: 'compare.spec.ts' });
    for (const reader of readers) expect(LOCAL_ONLY.filter(e => !e.title)).toContainEqual(expect.objectContaining(reader));
  });
});

describe('testListText', () => {
  it('writes one line per test in the form Playwright reads', () => {
    expect(testListText([t('1', 'desktop', 'a.spec.ts', 'group', 'title'), t('2', 'mobile', 'b.spec.ts', 'x')]))
      .toBe('[desktop] › a.spec.ts › group › title\n[mobile] › b.spec.ts › x\n');
  });
});

describe('parseRecord', () => {
  const planned = t('1', 'desktop', 'a.spec.ts', 'x');
  it('reads the plan, the tests that ran and the end', () => {
    const text = [{ planned: [planned] }, { ran: '1', project: 'desktop', status: 'passed' }, { end: 'passed' }].map(l => JSON.stringify(l)).join('\n');
    expect(parseRecord(text)).toEqual({ planned: [planned], ran: [{ id: '1', project: 'desktop', status: 'passed' }], ended: true });
  });
  it('is not ended when the run stopped halfway, also inside a line', () => {
    expect(parseRecord(`${JSON.stringify({ planned: [planned] })}\n{"ran":"1","pro`)).toEqual({ planned: [planned], ran: [], ended: false });
  });
});

describe('coverageProblems', () => {
  const a = t('1', 'desktop', 'a.spec.ts', 'x'), b = t('1', 'mobile', 'a.spec.ts', 'x');
  const ran = (test: typeof a, status = 'passed') => ({ id: test.id, project: test.project, status });
  const here = (...tests: ReturnType<typeof ran>[]) => ({ ran: tests, away: false });
  const there = (...tests: ReturnType<typeof ran>[]) => ({ ran: tests, away: true });
  it('is empty when every test ran once over all machines', () => {
    expect(coverageProblems('visual', [a, b], [here(ran(a)), there(ran(b))])).toEqual([]);
  });
  it('names a missing test', () => {
    expect(coverageProblems('visual', [a, b], [here(ran(a)), there()])).toEqual(['visual: did not run: [mobile] › a.spec.ts › x']);
  });
  it('names a test that ran on both machines', () => {
    expect(coverageProblems('visual', [a], [here(ran(a)), there(ran(a))])).toEqual(['visual: ran 2 times: [desktop] › a.spec.ts › x']);
  });
  it('names a test the full list does not hold', () => {
    expect(coverageProblems('visual', [a], [here(ran(a)), there(ran(b))])).toEqual(['visual: not in the full list: 1 [mobile]']);
  });
  it('refuses an empty full list', () => {
    expect(coverageProblems('visual', [], [here(), there()])).toEqual(['visual: the full list of tests is empty']);
  });
  it('names a test the second machine skipped, but not one skipped here', () => {
    expect(coverageProblems('visual', [a, b], [here(ran(a, 'skipped')), there(ran(b, 'skipped'))]))
      .toEqual(['visual: skipped on the second machine (add it to LOCAL_ONLY or REMOTE_SKIPS): [mobile] › a.spec.ts › x']);
  });
  it('accepts a skip there that is on the list of known skips', () => {
    const known = [{ suite: 'visual', file: 'a.spec.ts', title: 'x', why: 'skips on every machine' }];
    expect(coverageProblems('visual', [a], [there(ran(a, 'skipped'))], known)).toEqual([]);
    expect(coverageProblems('ui-library', [a], [there(ran(a, 'skipped'))], known)).toHaveLength(1);
  });
});

describe('a gate on two machines', () => {
  const scripts: Record<string, string> = JSON.parse(readFileSync(new URL('package.json', root), 'utf8')).scripts;
  const script = (name: string) => scripts[name]!;
  const x = t('1', 'desktop', 'a.spec.ts', 'x'), safari = t('2', 'webkit', 'a.spec.ts', 'x'), account = t('3', '', 'accounts.spec.ts', 'x');
  const parts = { visual: { local: [safari], remote: [x] }, accounts: { local: [], remote: [account] } };
  const files = (name: string) => ({ list: `/out/${name}.list`, record: `/out/${name}.jsonl` });
  const names = ['check', 'visual', 'accounts', 'deploy'];
  const extra = ' --test-list "$WB_TEST_LIST" --add-reporter tests/support/ran-tests-reporter.mjs';

  it('gives a suite one group per machine, and only the far one when nothing of it stays here', () => {
    const groups = twoMachineGroups(gateGroups(names, script, null), parts, files);
    expect(groups.map(g => [g.name, g.suite, g.away ?? false])).toEqual([
      ['build-dist', undefined, false], ['build-cloud', undefined, false], ['visual', 'visual', false], ['visual-away', 'visual', true],
      ['check', undefined, false], ['accounts-away', 'accounts', true], ['deploy', undefined, false],
    ]);
    const visual = groups.find(g => g.name === 'visual')!;
    expect(visual.commands).toEqual([`playwright test${extra}`]);
    expect(visual.env).toEqual({ WB_TEST_LIST: '/out/visual.list', WB_RAN_TESTS: '/out/visual.jsonl' });
  });

  it('lets a returned part start after the steps on its ports are over, and no step wait for a part that is away', () => {
    const groups = twoMachineGroups(gateGroups(names, script, null), parts, files);
    const waits = (name: string) => { const { needs, after } = groups.find(g => g.name === name)!; return { needs, after }; };
    expect(waits('visual-away')).toEqual({ needs: ['build-dist', 'build-cloud'], after: ['visual'] });
    expect(waits('deploy')).toEqual({ needs: ['build-dist'], after: [] });
    expect(waits('accounts-away')).toEqual({ needs: [], after: ['deploy'] });
    expect(serialOrder(groups).map(g => g.name).slice(-2).sort()).toEqual(['accounts-away', 'visual-away']);
  });

  it('builds the job of the second machine from the same commands', () => {
    const groups = twoMachineGroups(gateGroups(names, script, null), parts, files);
    const job = remoteJob(groups, parts, 24300);
    expect(job.builds).toEqual(['pnpm build:test', 'pnpm build:cloud:test']);
    const steps = job.lanes.flat();
    expect(steps.map(s => s.name).sort()).toEqual(['accounts-away', 'visual-away']);
    const visual = steps.find(s => s.name === 'visual-away')!;
    expect(visual.commands).toEqual([`playwright test${extra}`]);
    expect(visual.list).toBe('[desktop] › a.spec.ts › x\n');
    expect(new Set(steps.map(s => s.env.PORT)).size).toBe(steps.length);
  });

  it('knows a lane for every suite that has tests to send, and every real script ends with the Playwright run', () => {
    expect(GATE_STEPS.filter(s => s.remote).map(s => s.name).sort()).toEqual(Object.keys(REMOTE_PROJECTS).sort());
    for (const step of GATE_STEPS.filter(s => s.remote)) {
      const last = gateGroups([step.name], script, null).find(g => g.name === step.name)!.commands.at(-1)!;
      expect(last.startsWith('pnpm ') ? script(last.slice(5)) : last).toMatch(/(^|&& |=\S+ )playwright test( -c \S+)?$/);
    }
  });
});
