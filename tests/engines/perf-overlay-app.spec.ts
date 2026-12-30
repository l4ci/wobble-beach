import { clickTile } from '../support/play-panel';
import { expect, type Page } from '@playwright/test';
import { test } from './signaling';
import { closeOpenedPages, openApp } from './online-player';
import { playFirstMatch } from '../support/first-match';
import { display, expectLine, SIZES, toggle } from './perf-line';
import { decodePerfHistory } from '../../src/storage/perf-history';
import { KEYS } from '../../src/storage/keys';

// Performance overlay (#2967) in the built app: a real match over a real WebRTC link, switch on for Anna and off for Ben.
test.afterEach(closeOpenedPages);

const phase = (page: Page) => page.evaluate(() => window.__wbDebug!.online.phase);
const stored = (page: Page) => page.evaluate(key => localStorage.getItem(key), KEYS.perfHistory);


test('shows the real connection to the player with the switch on, and keeps the match until the switch goes off', async ({ browser }, info) => {
  test.setTimeout(120_000);
  const a = await openApp(browser, 'Anna'), b = await openApp(browser, 'Ben', 3);
  for (const { page } of [a, b]) { page.setDefaultTimeout(10_000); await playFirstMatch(page); }
  await display(a.page);
  await expect(a.page.locator('#l-fps')).toHaveText('Leistungsanzeige');
  await toggle(a.page);
  await expect(a.page.locator('#settings-perf')).toBeHidden();
  await a.page.keyboard.press('Escape');
  const overlay = a.page.locator('#perf-overlay');
  await expect(overlay).toBeVisible();
  await expect(overlay).not.toHaveAttribute('data-link');   // the menu has no connection

  for (const page of [a.page, b.page]) { await page.click('#m-playbig'); await clickTile(page, '#oc-quick'); }
  await expect.poll(() => phase(a.page), { timeout: 30_000 }).toBe('playing');
  await expect(overlay).toHaveAttribute('data-link', '');
  await expect(overlay.locator('.po-fps')).toHaveText(/^\d+ FPS · \d+\.\d ms$/);
  await expect(overlay.locator('.po-link > span')).toHaveText(/^(gut|mittel|schwach) · \d+ ms ± \d+ ms$/, { timeout: 15_000 });
  await expect(overlay.locator('.po-path')).toHaveText(/^Direkt(, gleiches Netz)? · UDP$/);   // by the addresses this machine has
  await expect(overlay.locator('.po-wait')).toHaveText(/^Gewartet: \d+,\d s$/);
  expect(await overlay.textContent()).not.toMatch(/\d+\.\d+\.\d+\.\d+|localhost|Ben/);
  await expect(a.page.locator('#link-mark')).toBeHidden();
  // Off: the match looks as before, and nothing of the overlay is there.
  await expect(b.page.locator('#link-mark')).toBeVisible();
  await expect(b.page.locator('#perf-overlay')).toHaveCount(0);

  for (const [width, height] of SIZES) {
    await a.page.setViewportSize({ width, height });
    await a.page.waitForTimeout(700);   // real wait: the display reads twice a second
    await expectLine(a.page, `match at ${width}x${height}`);
    await a.page.screenshot({ path: info.outputPath(`match-${width}x${height}.png`) });
  }
  await b.page.screenshot({ path: info.outputPath('match-off.png') });

  await b.page.evaluate(() => window.__wbDebug!.online.dropLink());
  await expect.poll(() => phase(a.page), { timeout: 10_000 }).toBe('reconnecting');
  await expect.poll(() => phase(a.page), { timeout: 30_000 }).toBe('playing');
  await a.page.waitForTimeout(1500);   // real wait: the new link is heard before the next silence starts
  // Ben's page stands still for three seconds: Anna gets no packet in that time.
  const debug = await b.page.context().newCDPSession(b.page);
  await debug.send('Debugger.enable');
  await debug.send('Debugger.pause');
  await a.page.waitForTimeout(3000);   // real wait: the length of the silence
  await expect(overlay.locator('.po-wait')).not.toHaveText('Gewartet: 0,0 s');
  await debug.send('Debugger.resume'); await debug.detach();
  await expect.poll(() => phase(a.page), { timeout: 30_000 }).toBe('playing');
  await b.page.keyboard.press('Escape');
  await b.page.click('#p-main');
  await expect.poll(() => phase(a.page), { timeout: 15_000 }).toBe('ended');

  const open = a.page.locator('#oe-perf button');
  await expect(open).toBeVisible();
  const history = decodePerfHistory((await stored(a.page))!)!;
  expect(history.samples.length).toBeGreaterThan(2);
  expect(history.samples.length).toBeLessThanOrEqual(Math.ceil(history.length / 1000) + 1);
  expect(history.paths[0]).toMatchObject({ kind: expect.stringMatching(/^(lan|direct)$/), transport: 'udp' });
  const loss = history.events.filter(e => e.kind === 'lost').sort((x, y) => y.ms - x.ms)[0]!;
  expect(loss.ms).toBeGreaterThan(2000); expect(loss.ms).toBeLessThan(6000);
  expect(await stored(b.page)).toBeNull();
  await expect(b.page.locator('#oe-perf')).toBeHidden();
  for (const [width, height] of SIZES) {
    await a.page.setViewportSize({ width, height });
    await a.page.waitForTimeout(700);   // real wait: the arena of the new size is drawn
    await expectLine(a.page, `result at ${width}x${height}`);
    await a.page.screenshot({ path: info.outputPath(`result-${width}x${height}.png`) });
    await open.click();
    await expect(a.page.locator('#perf-last li[data-event=lost]').first()).toHaveText(/^Verbindung \d+ Sekunden? weg bei 0:\d\d$/);
    await a.page.waitForTimeout(400);   // real wait: the popup's entry motion, for the picture
    await a.page.screenshot({ path: info.outputPath(`last-${width}x${height}.png`) });
    await a.page.keyboard.press('Escape');
    await expect(a.page.locator('#perf-last')).toHaveCount(0);
  }

  await a.page.click('#oe-leave');
  await expect(a.page.locator('#online-end')).toBeHidden();
  await a.page.reload();   // the last match outlives the page
  await a.page.waitForFunction(() => !!window.__wbDebug);
  await display(a.page);
  await expect(a.page.locator('#settings-perf button')).toBeVisible();
  await expect(a.page.locator('#settings-perf .rl')).toHaveText(/\S/);
  await a.page.screenshot({ path: info.outputPath('settings.png') });
  await toggle(a.page);
  await expect(a.page.locator('#settings-perf')).toBeHidden();
  expect(await stored(a.page)).toBeNull();
  expect([...a.errors, ...b.errors]).toEqual([]);
});

// A fixed day for each kind of flag (#3175): the flag and the weekend medal change with the calendar, and this test must not.
for (const [kind, day, medals] of [['theme week', '2027-04-22', 0], ['holiday on a weekend', '2026-12-20', 1], ['season', '2027-07-15', 0]] as const) {
  test(`is one line clear of the flag and the controls on the home screen, with the flag of a ${kind}`, async ({ browser }, info) => {
    test.setTimeout(60_000);
    const { page, errors } = await openApp(browser, 'Anna', 0, {}, 'dist', p => p.clock.setFixedTime(new Date(`${day}T12:00:00`)));
    page.setDefaultTimeout(10_000);
    await display(page); await toggle(page); await page.keyboard.press('Escape');
    await expect(page.locator('#perf-overlay')).toHaveAttribute('data-corner', '');
    for (const [width, height] of SIZES) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(700);   // real wait: the display reads twice a second
      await expect(page.locator('#m-week')).toBeVisible();
      await expect(page.locator('#m-step1-weekend').filter({ visible: true })).toHaveCount(medals);
      await page.screenshot({ path: info.outputPath(`menu-${width}x${height}.png`) });
      await expectLine(page, `main menu at ${width}x${height}`, true);
    }
    expect(errors).toEqual([]);
  });
}

test('is one line clear of the controls in a bot match, on its pause card and beside the notice of the match', async ({ browser }, info) => {
  test.setTimeout(60_000);
  const { page, errors } = await openApp(browser, 'Anna');
  page.setDefaultTimeout(10_000);
  await display(page); await toggle(page); await page.keyboard.press('Escape');
  await expect(page.locator('#perf-overlay')).toHaveAttribute('data-corner', '');
  await page.click('#m-playbig');   // a new player's first PLAY starts the match
  await expect(page.locator('#menu')).toHaveClass(/hidden/);
  await expect(page.locator('#perf-overlay')).not.toHaveAttribute('data-corner');
  await expectLine(page, 'bot match');
  await page.click('#menubtn');
  await expect(page.locator('#p-main')).toBeVisible();
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(700);   // real wait: the display reads twice a second
    await expectLine(page, `pause at ${width}x${height}`);
    await page.screenshot({ path: info.outputPath(`pause-${width}x${height}.png`) });
  }
  // The notice of the match in progress takes the place of the flag and reaches further to the right.
  await page.goto(page.url().split('#')[0]!);
  const notice = page.locator('#m-step1 > .open-match');
  await expect(notice).toBeVisible();
  await expect(page.locator('#perf-overlay')).toHaveAttribute('data-corner', '');
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(700);   // real wait: the display reads twice a second
    await expectLine(page, `notice at ${width}x${height}`, true);
    await page.screenshot({ path: info.outputPath(`notice-${width}x${height}.png`) });
  }
  expect(errors).toEqual([]);
});

test('stands above the score of a match of two against two, with its four names', async ({ browser }, info) => {
  test.setTimeout(60_000);
  const { page, errors } = await openApp(browser, 'Anna');
  page.setDefaultTimeout(10_000);
  await display(page); await toggle(page); await page.keyboard.press('Escape');
  await page.evaluate(() => { location.hash = '#/play/2v2'; });
  await page.click('#tm-go');
  await expect.poll(() => page.evaluate(() => window.__wbDebug!.session().match.blobs.length)).toBe(4);
  await expect(page.locator('#menu')).toHaveClass(/hidden/);
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(700);   // real wait: the display reads twice a second
    await expectLine(page, `2v2 at ${width}x${height}`);
    await page.screenshot({ path: info.outputPath(`team-${width}x${height}.png`) });
  }
  expect(errors).toEqual([]);
});
