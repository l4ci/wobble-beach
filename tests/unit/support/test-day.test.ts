import { readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { shiftDate, TEST_DAY } from '../../support/test-day';
import { sourceFiles } from '../../support/source-files';

// The engine suite is left out: its pages talk to a real server, and its specs import Playwright's own `test` (#3285).
const FILES = ['visual', 'ui-library', 'accounts', 'support']
  .flatMap(dir => sourceFiles(join(process.cwd(), 'tests', dir)))
  .filter(file => !file.endsWith('support/test-day.ts'));

/** The ways around the test day. A spec names another day with `page.clock` or the `clock` option; those are not listed. */
const BYPASSES: readonly (readonly [what: string, line: RegExp])[] = [
  ['the machine\'s date for the whole test', /\btestDay:\s*null\b/],
  ['a replaced Date', /\b(?:window|globalThis|self)\.Date\s*=(?!=)|\bDate\.now\s*=(?!=)|stubGlobal\(\s*['"]Date['"]/],
  ['the machine\'s date on the page clock', /\.clock\.(?:install|pauseAt|setFixedTime|setSystemTime)\(.*(?:new Date\(\s*\)|(?<!=> )\bDate\.now\(\))/],
  ['a browser without the shared fixture', /\b(?:chromium|webkit|firefox|browserType)\.(?:launch\w*|connect\w*)\(/],
];

/** `file:line` of every bypass in `source` without a `// test day: <reason>` comment on it or in the three lines above. */
function unexplained(file: string, source: string): string[] {
  const lines = source.split('\n');
  return lines.flatMap((line, i) => BYPASSES
    .filter(([, pattern]) => pattern.test(line) && !lines.slice(Math.max(0, i - 3), i + 1).some(l => /\/\/ test day: \S/.test(l)))
    .map(([what]) => `${file}:${i + 1}: ${what}`));
}

describe('the test day of the browser suites', () => {
  it('has no way around it without a named reason', () => {
    expect(FILES.length).toBeGreaterThan(100);
    expect(FILES.flatMap(file => unexplained(relative(process.cwd(), file), readFileSync(file, 'utf8')))).toEqual([]);
  });

  it.each([
    'test.use({ testDay: null });',
    'window.Date = FakeDate;',
    'Date.now = () => 0;',
    'await page.clock.install(); await page.clock.pauseAt(new Date());',
    'await page.clock.setFixedTime(Date.now() + 1000);',
    'const own = await chromium.launch();',
  ])('finds `%s`, unless a reason stands above it', line => {
    expect(unexplained('a.spec.ts', line)).toHaveLength(1);
    expect(unexplained('a.spec.ts', `// test day: a reason\n${line}`)).toEqual([]);
    expect(unexplained('a.spec.ts', `// test day:\n${line}`)).toHaveLength(1);
  });

  it('lets a spec name its day, and read the page\'s time', () => {
    expect(unexplained('a.spec.ts', [
      "await page.clock.setFixedTime(new Date('2026-11-22T12:00:00Z'));",
      'await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));',
    ].join('\n'))).toEqual([]);
  });

  describe('the shifted Date', () => {
    const Real = Date;
    afterEach(() => { vi.useRealTimers(); globalThis.Date = Real; Reflect.deleteProperty(globalThis, '__wbShiftedDate'); });

    it('is a Thursday that goes on, keeps given times and holds its first offset', () => {
      vi.useFakeTimers({ toFake: ['Date'], now: 5_000 });
      const Machine = Date;
      shiftDate(TEST_DAY - 5_000);
      shiftDate(0);
      expect([Date.now(), new Date().getTime(), new Date().getUTCDay()]).toEqual([TEST_DAY, TEST_DAY, 4]);
      vi.advanceTimersByTime(250);
      expect(Date.now()).toBe(TEST_DAY + 250);
      expect(new Date(0).getTime()).toBe(0);
      expect(new Date(2026, 0, 2).getDate()).toBe(2);
      expect((Date as unknown as () => string)()).toBe(new Machine(TEST_DAY + 250).toString());
      expect(new Date()).toBeInstanceOf(Machine);
      const before = Date.now;   // a fixture that moves the clock for one render, and puts it back
      // test day: the shifted Date under test.
      Date.now = () => before() + 1_000;
      expect(Date.now()).toBe(TEST_DAY + 1_250);
    });
  });
});
