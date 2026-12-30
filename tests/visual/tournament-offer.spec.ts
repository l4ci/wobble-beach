import { clickTile } from '../support/play-panel';
import { expect, test, type Page, type WebSocketRoute } from '@playwright/test';
import { linkedSaves } from './account-saves';
import { seedPage } from './boot-page';
import { openPlay, settleHome } from './menu-entry';
import { PRESETS, twoKontoDocs } from './presets';
import { sessionJson, stubApi } from '../support/cloud-api';
import { CUSTOM_DEFAULT, encodeChallengeRules } from '../../packages/shared/src/protocol';

/** A friend's invitation to a tournament (#2892) in the real game: the test plays the presence server, everything else is the real wiring. */
test.use({ locale: 'en-US' });
const HOST = 'Friend0000000000000001', RULES = encodeChallengeRules({ custom: CUSTOM_DEFAULT, turbo: false, setsMode: 1 })!;
const offerBox = (page: Page) => page.locator('#tour-offer');

/** Boots signed in, with one friend, and returns what the presence server can do. */
async function boot(page: Page): Promise<{ offer(): void; heard: string[] }> {
  const saves = linkedSaves(twoKontoDocs), heard: string[] = [];
  let socket: WebSocketRoute | null = null;
  const say = (m: object): void => { socket!.send(JSON.stringify(m)); };
  await page.routeWebSocket(/.*/, ws => {
    if (!new URL(ws.url()).pathname.endsWith('/presence')) return;
    ws.onMessage(raw => {
      const m = JSON.parse(String(raw)) as { t: string };
      heard.push(m.t);
      if (m.t === 'hello') { socket = ws; say({ t: 'self-state', state: 'online', showStatus: true }); say({ t: 'friend-state', publicId: HOST, state: 'online' }); say({ t: 'tour-invites' }); }
    });
  });
  await stubApi(page, { session: sessionJson({ accountId: 'acc1' }), answer: (route, path, request) => {
    if (path === '/api/account/presence/pass') return route.fulfill({ json: { pass: 'P'.repeat(43), expiresAt: Date.now() + 60_000 } });
    if (path === '/api/account/friends') return route.fulfill({ json: { friends: [{ publicId: HOST, name: 'Marlin', country: 'DE', level: 3, look: null, score: { won: 0, lost: 0 } }], incoming: [], outgoing: [], allowRequests: true, showStatus: true } });
    return saves(route, path, request);
  } });
  await seedPage(page, { preset: PRESETS.twoProfilesAccount });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const friends = page.waitForResponse('**/api/account/friends');
  await page.goto('/dist-cloud/index.html');
  await settleHome(page);
  await friends;
  await expect.poll(() => heard).toContain('hello');
  return { heard, offer: () => { say({ t: 'tour-offer', publicId: HOST, room: 'r'.repeat(22), places: 8, taken: 3, rules: RULES }); } };
}

/** Time for the message, the next tick and the first load of the dialog. */
const passBy = (page: Page) => page.waitForTimeout(700);

test('an invitation waits behind an open native dialog and shows when it closes @desktop', async ({ page }) => {
  const server = await boot(page);
  await page.evaluate(() => { const d = document.createElement('dialog'); d.id = 'in-the-way'; d.append(document.createElement('button')); document.body.append(d); d.showModal(); });
  server.offer(); await passBy(page);
  await expect(offerBox(page)).toHaveCount(0);
  await page.evaluate(() => { document.querySelector<HTMLDialogElement>('#in-the-way')!.close(); });
  await expect(offerBox(page)).toBeVisible();
  await expect(page.locator('#to-message')).toContainText('Marlin');
  await page.waitForTimeout(1100);   // the first second takes no answer
  await page.keyboard.press('Escape');
  await expect(offerBox(page)).toBeHidden();
  await expect.poll(() => server.heard).toContain('tour-decline');
});

test('an invitation waits while the bracket on this device covers the menu @desktop', async ({ page }) => {
  const server = await boot(page);
  await openPlay(page);
  await clickTile(page, '.modebtn[data-mode="tournament"]');
  await page.click('#t-players .slot.add');
  await page.click('#t-start');
  await expect(page.locator('#tour')).toBeVisible(); await expect(page.locator('#menu')).toHaveClass(/\bhidden\b/);
  server.offer(); await passBy(page);
  await expect(offerBox(page)).toHaveCount(0);
  expect(server.heard).not.toContain('tour-decline');
  await page.click('#t-abort'); await page.click('#t-abort-go');
  await expect(page.locator('#menu')).not.toHaveClass(/\bhidden\b/);
  await expect(offerBox(page)).toBeVisible();
});
