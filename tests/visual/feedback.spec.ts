import { expect, test } from '@playwright/test';
import { stubApi } from '../support/cloud-api';
import { installMenuPad } from '../support/menu-pad';
import { seedPage } from './boot-page';
import { accountJson } from './panel-boot';
import { PRESETS } from './presets';
import { expectBooted } from './wait-for-state';
import { winMatch } from './win-match';

test('feedback: from the settings over the keyboard to an anonymous message, and back (#3096) @desktop', async ({ page }) => {
  await seedPage(page, { preset: PRESETS.player, clear: true });
  await stubApi(page, { session: () => accountJson(false), rest: 200, answer: () => undefined });
  const sent: { headers: Record<string, string>; body: Record<string, unknown> }[] = [];
  await page.route('**/api/feedback', async route => {
    const request = route.request();
    if (request.method() === 'GET') return route.fulfill({ json: { on: true } });
    sent.push({ headers: await request.allHeaders(), body: request.postDataJSON() as Record<string, unknown> });
    return route.fulfill({ json: { replay: false } });
  });
  await page.context().addCookies([{ name: 'session', value: 'secret', url: test.info().project.use.baseURL! }]);
  await page.goto('/dist-cloud/index.html'); await expectBooted(page);
  await page.locator('#settings-button').click();
  await page.locator('#settings-feedback').click();
  await expect(page).toHaveURL(/#\/feedback$/);
  // The menu takes Space, the arrows and Enter for itself; in the text they must stay with the player.
  await page.locator('#fb-text').focus();
  await page.keyboard.type('Nice game');
  await page.keyboard.down('Enter'); await page.keyboard.down('Enter'); await page.keyboard.up('Enter');   // held: a new line for each repeat
  await page.keyboard.type('More beaches');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Escape');
  await expect(page.locator('#fb-text')).toHaveValue('Nice game\n\nMore beaches');
  await expect(page.locator('#m-feedback')).toBeVisible();
  await expect(page.locator('#fb-sender')).toBeVisible();   // signed in
  await page.locator('#fb-rate-5').click();
  await page.locator('#fb-send').click();
  await expect(page.locator('#fb-done')).toBeVisible();
  expect(sent).toHaveLength(1);
  expect(sent[0]!.body).toEqual({ id: expect.any(String), kind: 'feedback', account: false, text: 'Nice game\n\nMore beaches', rating: 5 });
  for (const name of ['authorization', 'cookie', 'x-csrf-token', 'x-wobble-build', 'referer']) expect(sent[0]!.headers, name).not.toHaveProperty(name);
  await page.locator('#fb-done').click();
  await expect(page.locator('#m-settings')).toBeVisible();
});

test('feedback: the pad walks from the faces over the text to Send (#3096) @desktop', async ({ page }) => {
  await seedPage(page, { preset: PRESETS.player, clear: true });
  await stubApi(page, { session: () => null, rest: 200, answer: () => undefined });
  await page.route('**/api/feedback', route => route.fulfill({ json: { on: true } }));
  const pad = await installMenuPad(page);
  await page.goto('/dist-cloud/index.html#/feedback');
  await expect(page.locator('#m-feedback')).toBeVisible();
  const face = page.locator('#fb-rate-3');
  // The form shows before the frame loop reads the pad, so on a slow start the first press can come too early.
  await expect(async () => {
    await face.focus();
    if (await face.getAttribute('aria-pressed') !== 'true') await pad.tap(0);
    await expect(face).toHaveAttribute('aria-pressed', 'true', { timeout: 500 });
  }).toPass({ timeout: 10_000 });
  await pad.tap(13);
  await expect(page.locator('#fb-text')).toBeFocused();
  await pad.tap(13);
  await expect(page.locator('#fb-send')).toBeFocused();
});

test('feedback: the answer of the server check keeps the focus, and a bug report names the screen before the settings (#3096) @desktop', async ({ page }) => {
  await seedPage(page, { preset: PRESETS.player, clear: true });
  await stubApi(page, { session: () => accountJson(false), rest: 200, answer: () => undefined });
  let answer = (): void => {}, sent: { tech?: { from: string } } = {};
  const asked = new Promise<void>(resolve => { answer = resolve; });
  await page.route('**/api/feedback', async route => {
    if (route.request().method() === 'GET') { await asked; return route.fulfill({ json: { on: true } }); }
    sent = route.request().postDataJSON() as typeof sent;
    return route.fulfill({ json: { replay: false } });
  });
  await page.goto('/dist-cloud/index.html'); await expectBooted(page);
  await page.locator('#settings-button').click();
  await page.locator('#settings-feedback').click();
  const account = page.locator('#c-fb-as button').last();
  await account.focus();
  await account.evaluate(e => { e.dataset.before = '1'; });
  const checked = page.waitForResponse(r => r.url().endsWith('/api/feedback'));
  answer(); await checked;
  await expect(page.locator('#c-fb-as [data-before]')).toHaveCount(0);   // the row was drawn again
  await expect(account).toBeFocused();
  await page.locator('#fb-tab-bug').click();
  await expect(page.locator('#fb-from')).toHaveText('Home');
  await page.locator('#fb-text').fill('It stopped');
  await page.locator('#fb-send').click();
  await expect(page.locator('#fb-done')).toBeVisible();
  expect(sent.tech?.from).toBe('m-step1');
});

test('feedback: after the tenth match the home screen asks for a rating, once, and a face opens the form with it (#3096) @desktop @mobile', async ({ page }) => {
  await seedPage(page, { preset: PRESETS.player, clear: true, once: { storage: 'session', key: 'ask-seeded' } }, () => {
    localStorage.setItem('bv.ratingAsk.v1', JSON.stringify({ matches: 9, days: 1, last: '2026-1-1', asked: null }));
  });
  await stubApi(page, { session: () => null, rest: 200, answer: () => undefined });
  await page.route('**/api/feedback', route => route.fulfill({ json: { on: true } }));
  await page.goto('/dist-cloud/index.html?wbdebug=1#/career');
  await page.locator('#m-career .career-opp[data-state="next"] button[data-career]').click();
  const asked = page.waitForRequest('**/api/feedback');
  await winMatch(page);
  await asked;
  await expect(page.locator('.ra-card')).toHaveCount(0);   // not over the result
  await page.locator('#go-exit').click();
  await expect(page.locator('.ra-card')).toBeVisible();
  await page.locator('#ra-rate-4').click();
  await expect(page.locator('#fb-rate-4')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#m-feedback-back').click();
  await expect(page.locator('#m-playbig')).toBeVisible();
  await expect(page.locator('.ra-card')).toHaveCount(0);
  expect(await page.evaluate(() => (JSON.parse(localStorage.getItem('bv.ratingAsk.v1')!) as { asked: number }).asked)).toBeGreaterThan(0);
});
