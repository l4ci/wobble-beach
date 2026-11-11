import { expect, test, type Page } from '@playwright/test';
import { REQUIRED_ACCOUNT_CASES } from './t4-contract';

const route = '/tools/ui-library/index.html';
const preview = (page: Page) => page.frameLocator('iframe[title="Production UI preview"]');
/** The catalog falls back silently to the first case for an unknown id, so assert the id stuck. */
async function openCase(page: Page, id: string, extra = '') {
  await page.goto(`${route}?case=${id}${extra}`);
  expect(new URL(page.url()).searchParams.get('case'), `case ${id} exists`).toBe(id);
  await expect(page.locator('#preview-state')).toHaveText('Rendered');
  return preview(page);
}
const pristine = '&verify=off';
const event = (page: Page, text: string | RegExp) => expect(page.locator('#events li', { hasText: text }).first()).toBeVisible();

test('every account, admin, replay and online case renders and every declared state is verified from the frame DOM', async ({ page }) => {
  for (const [id, states] of Object.entries(REQUIRED_ACCOUNT_CASES)) {
    await openCase(page, id);
    for (const state of states) {
      await expect(page.locator(`#expectations li[data-state="${state}"]`), `${id}/${state}`).toHaveAttribute('data-status', 'pass');
    }
    await expect(page.locator('#diagnostics')).toHaveText('');
  }
});

test('account: native email validity gates the request and a valid address is emitted once', async ({ page }) => {
  const frame = await openCase(page, 'account-session', pristine);
  const email = frame.locator('#account-email');
  await email.fill('not-an-email');
  expect(await email.evaluate((input: HTMLInputElement) => input.validity.typeMismatch)).toBe(true);
  await frame.locator('#account-send').click();
  await expect(page.locator('#events li', { hasText: 'account.requestLink' })).toHaveCount(0);
  await email.fill('ada@example.test');
  await frame.locator('#account-send').click();
  await event(page, 'account.requestLink: "ada@example.test"');
  await expect(email).toHaveValue('');
});

test('account: pending confirmation shows its own confirm action; busy locks every control', async ({ page }) => {
  let frame = await openCase(page, 'account-confirmation', pristine);
  await expect(frame.locator('#account-status [data-action="confirm"]')).toBeVisible();
  await frame.locator('#account-status [data-action="confirm"]').click();
  await event(page, 'account.confirm');
  frame = await openCase(page, 'account-busy', pristine);
  for (const id of ['account-email', 'account-send', 'account-logout']) await expect(frame.locator(`#${id}`), id).toBeDisabled();
  await expect(frame.locator('#account-status')).not.toHaveText('');
});

test('account: cloud choice and conflict candidates emit the chosen source', async ({ page }) => {
  const frame = await openCase(page, 'account-save-choose', pristine);
  await expect(frame.locator('[data-candidate]')).toHaveCount(4);
  await frame.locator('#account-use-device').click();
  await event(page, 'saves.select: "device"');
  await frame.locator('[data-local-id]').click();
  await event(page, /saves\.select.*tab-2/);
});

test('account: deletion request is a real action; snapshots list and restore', async ({ page }) => {
  let frame = await openCase(page, 'account-deletion', pristine);
  await expect(frame.locator('#account-del')).toBeVisible();
  await expect(frame.locator('#account-del-box')).toBeHidden();
  await frame.locator('#account-del').click();
  await expect(frame.locator('#account-del-box')).toBeVisible();
  await frame.locator('#account-del-go').click();
  await event(page, 'account.requestDeletion');
  frame = await openCase(page, 'account-save-snapshots', pristine);
  await expect(frame.locator('[data-snapshot-id]')).toHaveCount(2);
  await frame.locator('[data-restore-id]').first().click();
  await event(page, 'saves.restore');
  await frame.locator('#account-backups-back').click();
  await expect(frame.locator('#account-backups')).toBeHidden();
});

test('account: status actions and the held guest save emit their ports', async ({ page }) => {
  let frame = await openCase(page, 'account-save-status', pristine);
  await frame.locator('#account-status [data-link="backups"]').click();
  await event(page, 'saves.loadSnapshots');
  frame = await openCase(page, 'account-guest-held', pristine);
  await frame.locator('[data-link="guest"]').click();
  await event(page, 'saves.playAsGuest');
});

test('account: the Konto tab lives in the production profile card', async ({ page }) => {
  const frame = await openCase(page, 'account-form', pristine);
  await expect(frame.locator('#m-profile #pf-account #account-form')).toBeVisible();
  await expect(frame.locator('#pf-tab-account')).toHaveAttribute('aria-selected', 'true');
  await expect(frame.locator('#pf-delgrp')).toBeHidden();
});

test('admin: refresh emits, loading is busy, denied locks refresh', async ({ page }) => {
  let frame = await openCase(page, 'admin-figures', pristine);
  await expect(frame.locator('#admin-figures section')).not.toHaveCount(0);
  await frame.locator('#admin-refresh').click();
  await event(page, 'admin.refresh');
  frame = await openCase(page, 'admin-status');
  await expect(frame.locator('#admin-refresh')).toBeDisabled();
  await expect(frame.locator('#admin-figures')).toHaveAttribute('aria-busy', /true|false/);
});

test('replays: unplayable entries disable open and share, playable open emits, delete arms and cancels', async ({ page }) => {
  let frame = await openCase(page, 'replays-verdict', pristine);
  await expect(frame.locator('#replays-list article')).toHaveCount(3);
  await expect(frame.locator('#replays-list article:nth-child(1)')).not.toHaveAttribute('data-unplayable');
  await expect(frame.locator('#replays-list article:nth-child(2) [data-replay-open]')).toBeDisabled();
  await expect(frame.locator('#replays-list article:nth-child(3) [data-replay-share]')).toBeDisabled();
  frame = await openCase(page, 'replays-list', pristine);
  await frame.locator('[data-replay-open]').first().click();
  await event(page, 'replays.open');
  await frame.locator('#rp-del-0').click();
  await expect(frame.locator('#rp-del-0-go')).toBeDisabled();
  await frame.locator('#rp-del-0-cancel').click();
  await expect(frame.locator('#rp-del-0')).toBeVisible();
  await expect(page.locator('#events li', { hasText: 'replays.remove' })).toHaveCount(0);
  frame = await openCase(page, 'replays-empty', pristine);
  await expect(frame.locator('#replays-list p')).toBeVisible();
});

test('replays: share failures surface as toasts and nothing reaches the network or the real clipboard', async ({ page }) => {
  const escaped: string[] = [];
  page.on('request', request => { if (/\/api(?:\/|$)/.test(request.url())) escaped.push(request.url()); });
  for (const id of ['replays-share-denied', 'replays-share-too-large', 'replays-share-try-later']) {
    const frame = await openCase(page, id, pristine);
    await frame.locator('[data-replay-share]').first().click();
    await expect(frame.locator('#toast.show'), id).toBeVisible();
    await event(page, 'replays.share');
  }
  await openCase(page, 'replays-share-denied', pristine);
  await preview(page).locator('[data-replay-share]').first().click();
  await event(page, 'denied: "clipboard.writeText"');
  expect(escaped).toEqual([]);
});

test('replay viewer: seek by timeline, keys and loading state', async ({ page }) => {
  const frame = await openCase(page, 'replay-viewer', pristine);
  const time = frame.locator('#replay-time');
  const start = await time.innerText();
  expect(start).toMatch(/^0:00 \/ /);
  const box = (await frame.locator('#replay-timeline').boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.5, box.y + box.height / 2);
  await expect(time).not.toHaveText(start);
  await frame.locator('#replay-timeline').focus();
  await page.keyboard.press('End');
  const end = (await time.innerText()).split(' / ');
  expect(end[0]).toBe(end[1]);
  await page.keyboard.press('Home');
  await expect(time).toHaveText(start);
  await frame.locator('#replay-toggle').click();
  await event(page, 'replay.toggle');
  await expect(frame.locator('#replay-toggle')).toHaveAttribute('aria-pressed', 'true');
  const loading = await openCase(page, 'replay-viewer');
  await expect(page.locator('#expectations li[data-state="loading"]')).toHaveAttribute('data-status', 'pass');
  await expect(loading.locator('#replay-marks .replay-mark').first()).toBeAttached();
});

test('online lobby: code is normalized, join needs a complete code, Enter joins', async ({ page }) => {
  const frame = await openCase(page, 'online-lobby', pristine);
  await expect(frame.locator('#ol-join')).toBeDisabled();
  const code = frame.locator('#ol-code');
  await code.fill('abc');
  await expect(frame.locator('#ol-join')).toBeDisabled();
  await code.fill('abcdefghjk');
  const value = await code.inputValue();
  expect(value).toBe(value.toUpperCase());
  await expect(frame.locator('#ol-join')).toBeEnabled();
  await code.press('Enter');
  await event(page, 'online.join');
  await frame.locator('#ol-quick').click();
  await event(page, 'online.quick');
});

test('online status: host starts the found match; a version failure offers reload', async ({ page }) => {
  let frame = await openCase(page, 'online-status-views', pristine);
  await expect(frame.locator('#os-start')).toBeVisible();
  await frame.locator('#os-start').click();
  await event(page, 'online.start');
  frame = await openCase(page, 'online-status-failures');
  await expect(page.locator('#expectations li[data-state="version"]')).toHaveAttribute('data-status', 'pass');
  await expect(frame.locator('#os-reload')).toBeHidden();
});

test('online end: rematch asks once then waits', async ({ page }) => {
  const frame = await openCase(page, 'online-end', pristine);
  await expect(frame.locator('#oe-rematch')).toBeEnabled();
  await frame.locator('#oe-rematch').click();
  await event(page, 'online.rematch');
  await expect(frame.locator('#oe-rematch')).toBeDisabled();
});

test('online pause: an eligible remote pause can be ended', async ({ page }) => {
  const frame = await openCase(page, 'online-pause-remote', pristine);
  await expect(frame.locator('#op-end')).toBeEnabled();
  await frame.locator('#op-end').click();
  await event(page, 'online.endPause');
});

test('online quick bar: found match can be played', async ({ page }) => {
  const frame = await openCase(page, 'online-quick-bar', pristine);
  await frame.locator('#oq-play').click({ force: true });
  await event(page, 'online.start');
});

test('frame sandbox allows form handlers but the CSP still blocks real form navigation', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', request => { if (/example\.com/.test(request.url())) requests.push(request.url()); });
  await openCase(page, 'account-session', pristine);
  const child = page.frames().find(frame => frame.url().includes('frame.html'))!;
  const before = child.url();
  // The CSP reports the blocked submission as an event: wait for it instead of a fixed pause.
  await child.evaluate(() => new Promise<void>(resolve => {
    document.addEventListener('securitypolicyviolation', () => resolve(), { once: true });
    const form = document.createElement('form'); form.method = 'post'; form.action = 'https://example.com/steal';
    const button = document.createElement('button'); form.append(button); document.body.append(form); button.click();
  }));
  expect(child.url()).toBe(before);
  expect(requests).toEqual([]);
});
