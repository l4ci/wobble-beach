import { expect, test } from '../support/test';
import { TEST_DAY } from '../support/test-day';
import { bootPage, seedPage } from './boot-page';

test.beforeEach(async ({ page }) => {
  await page.route('**/seed-fixture', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Preset fixture</title>' }));
});

test('session preset keeps UI writes and custom setup across reloads @desktop', async ({ page }) => {
  await seedPage(page, { preset: { saved: 'initial' }, once: { storage: 'session', key: 'seeded' } }, () => localStorage.setItem('custom', 'initial'));
  await page.goto('/seed-fixture');
  await page.evaluate(() => { localStorage.setItem('saved', 'edited'); localStorage.setItem('custom', 'edited'); });
  await page.reload();
  expect(await page.evaluate(() => [localStorage.getItem('saved'), localStorage.getItem('custom')])).toEqual(['edited', 'edited']);
});

test('unconditional preset resets on reload, and current-document seed registers no reload script @desktop', async ({ page }) => {
  await seedPage(page, { preset: { saved: 'initial' } });
  await page.goto('/seed-fixture');
  await page.evaluate(() => localStorage.setItem('saved', 'edited'));
  await page.reload();
  expect(await page.evaluate(() => localStorage.getItem('saved'))).toBe('initial');
  await seedPage(page, { preset: { current: 'one' }, now: true });
  await page.evaluate(() => localStorage.setItem('current', 'two'));
  await page.reload();
  expect(await page.evaluate(() => localStorage.getItem('current'))).toBe('two');
});

test('local missing-key guard preserves persisted data and skips custom setup @desktop', async ({ page }) => {
  await seedPage(page, { preset: { saved: 'initial' }, missing: 'saved' }, () => localStorage.setItem('custom', 'initial'));
  await page.goto('/seed-fixture');
  await page.evaluate(() => { localStorage.setItem('saved', 'edited'); localStorage.setItem('custom', 'edited'); });
  await page.reload();
  expect(await page.evaluate(() => [localStorage.getItem('saved'), localStorage.getItem('custom')])).toEqual(['edited', 'edited']);
});

test('local guard and clear seed once across a second tab @desktop', async ({ page, context }) => {
  await page.goto('/seed-fixture');
  await page.evaluate(() => localStorage.setItem('obsolete', 'old'));
  const options = { preset: { saved: 'initial' }, clear: true, once: { storage: 'local' as const, key: 'local-seeded', value: 'yes' } };
  await seedPage(page, options);
  await page.reload();
  expect(await page.evaluate(() => [localStorage.getItem('obsolete'), localStorage.getItem('local-seeded')])).toEqual([null, 'yes']);
  await page.evaluate(() => localStorage.setItem('saved', 'edited'));
  const second = await context.newPage();
  await second.route('**/seed-fixture', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Second tab</title>' }));
  await seedPage(second, options);
  await second.goto('/seed-fixture');
  expect(await second.evaluate(() => localStorage.getItem('saved'))).toBe('edited');
});

test('guarded reload reinstalls the deterministic clock after custom setup @desktop', async ({ page }) => {
  await seedPage(page, { preset: { saved: 'initial' }, once: { storage: 'session', key: 'seeded' }, clock: 'deterministic' }, () => {
    Math.random = () => 0.75;
    localStorage.setItem('setup-random', String(Math.random()));
  });
  const clock = () => page.evaluate(() => ({ time: Date.now(), random: Math.random(), tick: typeof window.__tick }));
  await page.goto('/seed-fixture');
  expect(await clock()).toEqual({ time: Date.UTC(2026, 0, 15, 12), random: 0.5, tick: 'function' });
  expect(await page.evaluate(() => localStorage.getItem('setup-random'))).toBe('0.75');
  await page.evaluate(() => { localStorage.setItem('saved', 'edited'); localStorage.setItem('setup-random', 'kept'); window.__tick(60); });
  await page.reload();
  expect(await clock()).toEqual({ time: Date.UTC(2026, 0, 15, 12), random: 0.5, tick: 'function' });
  expect(await page.evaluate(() => [localStorage.getItem('saved'), localStorage.getItem('setup-random')])).toEqual(['edited', 'kept']);
});

test('every page, frame and reload starts on the test day, and a spec\'s own clock wins (#3285) @desktop', async ({ page, browser }) => {
  await page.route('**/day-fixture', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Day</title><script>window.first = Date.now()</script><iframe src="/seed-fixture"></iframe>' }));
  await page.route('**/seed-fixture', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Frame</title>' }));
  const days = () => page.evaluate(() => [Reflect.get(window, 'first') as number, new Date().getTime(), (frames[0] as unknown as typeof globalThis).Date.now()]);
  const onTestDay = (times: number[]) => { for (const time of times) expect(Math.abs(time - TEST_DAY)).toBeLessThan(60_000); };
  await page.goto('/day-fixture');
  onTestDay(await days());
  const before = await page.evaluate(() => Date.now());
  await page.reload();
  onTestDay(await days());
  await expect.poll(() => page.evaluate(() => Date.now())).toBeGreaterThan(before);   // time goes on
  const other = await browser.newContext(), second = await other.newPage();
  onTestDay([await second.evaluate(() => Date.now())]);
  await other.close();
  await page.clock.install();   // no time named: still the test day
  await page.reload();
  onTestDay(await days());
  await page.clock.setFixedTime(new Date('2027-04-22T12:00:00Z'));
  expect(await page.evaluate(() => Date.now())).toBe(Date.parse('2027-04-22T12:00:00Z'));
});

test('boot waits for the frozen page before pinning daytime, season and frames @desktop', async ({ page }) => {
  await page.route('**/boot-fixture', route => route.fulfill({ contentType: 'text/html', body: `<!doctype html>
    <div id="m-step1" hidden></div><script>
      window.__wbDebug = {
        pinDaytime: value => {
          if (document.getElementById('m-step1').hidden) throw new Error('pinned before boot');
          localStorage.setItem('daytime', value);
        },
        pinSeason: value => localStorage.setItem('season', JSON.stringify(value)),
      };
      requestAnimationFrame(() => {});
      document.addEventListener('DOMContentLoaded', () => { document.getElementById('m-step1').hidden = false; });
    </script>` }));
  await bootPage(page, { url: '/boot-fixture', preset: { saved: 'initial' }, clock: 'deterministic', pins: { daytime: 'night', season: null, ticks: 5 } });
  expect(await page.evaluate(() => [localStorage.getItem('saved'), localStorage.getItem('daytime'), localStorage.getItem('season')])).toEqual(['initial', 'night', 'null']);
  expect(await page.evaluate(() => performance.now())).toBeCloseTo(5 * 1000 / 60);
});
