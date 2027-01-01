import { clickTile } from '../support/play-panel';
import { openCase } from './open-case';
import { expect, test, type Page } from '../support/test';
import { openVerifiedFrame } from './verified-frame';
import { de as deAccount } from '../../src/i18n/lang/de';
import { en as enAccount } from '../../src/i18n/lang/en';
import { es as esAccount } from '../../src/i18n/lang/es';
import { it as itAccount } from '../../src/i18n/lang/it';
import { pl as plAccount } from '../../src/i18n/lang/pl';
import { fr as frAccount } from '../../src/i18n/lang/fr';
import { tr as trAccount } from '../../src/i18n/lang/tr';
import { da as daAccount } from '../../src/i18n/lang/da';

const preview = (page: Page) => page.frameLocator('iframe[title="Production UI preview"]');
const pristine = '&verify=off';
const event = (page: Page, text: string | RegExp) => expect(page.locator('#events li', { hasText: text }).first()).toBeVisible();

test('account: shared email validity gates the request and keeps rejected addresses', async ({ page }) => {
  const frame = await openCase(page, 'account-session', { query: pristine });
  const email = frame.locator('#account-email');
  for (const raw of ['not-an-email', 'player@localhost', 'a..b@example.com']) {
    await email.fill(raw);
    await frame.locator('#account-send').click();
    await expect(page.locator('#events li', { hasText: 'account.requestLink' })).toHaveCount(0);
    await expect(frame.locator('#account-status')).toContainText(deAccount['account.status.email']);
    await expect(email).toHaveValue(raw);
  }
  await email.fill('ada@example.test');
  await frame.locator('#account-send').click();
  await event(page, 'account.requestLink: "ada@example.test"');
  // The fixture only emits the request; it never reports a successful send.
  await expect(email).toHaveValue('ada@example.test');
});

test('account: pending confirmation shows its own confirm action; busy locks every control', async ({ page }) => {
  let frame = await openCase(page, 'account-confirmation', { query: pristine });
  await expect(frame.locator('#account-status [data-action="confirm"]')).toBeVisible();
  await frame.locator('#account-status [data-action="confirm"]').click();
  await event(page, 'account.confirm');
  frame = await openCase(page, 'account-busy', { query: pristine });
  for (const id of ['account-email', 'account-send', 'account-logout']) await expect(frame.locator(`#${id}`), id).toBeDisabled();
  await expect(frame.locator('#account-status')).not.toHaveText('');
});

test('account: deletion request is a real action', async ({ page }) => {
  let frame = await openCase(page, 'account-deletion', { query: pristine });
  await expect(frame.locator('#account-del')).toBeVisible();
  await expect(frame.locator('#account-del-box')).toBeHidden();
  await frame.locator('#account-del').click();
  await expect(frame.locator('#account-del-box')).toBeVisible();
  await frame.locator('#account-del-go').click();
  await event(page, 'account.requestDeletion');
});

test('account: signing out other devices asks for a code first; Cancel gives the focus back to its link', async ({ page }) => {
  const frame = await openCase(page, 'account-sign-out-others', { query: pristine });
  await frame.locator('#account-others').click();
  await expect(frame.locator('#account-others-text')).toHaveText(deAccount['account.others.text']);
  await expect(frame.locator('#account-others-go')).toBeFocused();
  await frame.locator('#account-others-go').click();
  await event(page, 'account.requestSignOutOthers');
  await frame.locator('#account-others-cancel').click();
  await event(page, 'account.dismissSignOutOthers');
  await expect(frame.locator('#account-others-box')).toBeHidden();
  await expect(frame.locator('#account-others')).toBeFocused();
});

test('account: the conflict popup emits its choice', async ({ page }) => {
  const frame = await openCase(page, 'save-conflict', { query: `${pristine}&view=whole` });
  await frame.locator('[data-keep="other"]').click();
  await frame.locator('[data-act="confirm"]').click();
  await event(page, 'saves.resolve: "other"');
});

test('account: save-conflict-economy-live shows the guest-import note on the selection step only and still emits its choice', async ({ page }) => {
  const frame = await openCase(page, 'save-conflict-economy-live', { query: `${pristine}&view=whole` });
  await expect(frame.locator('#save-conflict .sc-note')).toHaveText('Gold und Gegenstände aus dem Gastspiel werden nicht in dein Konto übernommen.');
  await frame.locator('[data-keep="other"]').click();
  await expect(frame.locator('#save-conflict [data-act="confirm"]')).toBeVisible();
  await expect(frame.locator('#save-conflict .sc-note')).toHaveCount(0);
  await frame.locator('[data-act="confirm"]').click();
  await event(page, 'saves.resolve: "other"');
});

test('account: the form lives in its own Account window, without the profile editor', async ({ page }) => {
  const frame = await openCase(page, 'account-form', { query: pristine });
  await expect(frame.locator('#m-account #account-form')).toBeVisible();
  await expect(frame.locator('#m-account [role="tab"]')).toHaveCount(0);
  await expect(frame.locator('#pf-delgrp')).toBeHidden();
});

test('admin: refresh emits, loading is busy, denied locks refresh', async ({ page }) => {
  let frame = await openCase(page, 'admin-figures', { query: pristine });
  await expect(frame.locator('#admin-figures section')).not.toHaveCount(0);
  await frame.locator('#admin-refresh').click();
  await event(page, 'admin.refresh');
  frame = await openCase(page, 'admin-status');
  await expect(frame.locator('#admin-refresh')).toBeDisabled();
  await expect(frame.locator('#admin-figures')).toHaveAttribute('aria-busy', /true|false/);
});

test('replays: unplayable entries offer only Delete, the picture and Play open the replay, delete arms and cancels', async ({ page }) => {
  let frame = await openCase(page, 'replays-verdict', { query: pristine });
  await expect(frame.locator('#replays-list article')).toHaveCount(3);
  await expect(frame.locator('#replays-list article:not([data-unplayable])')).toHaveCount(1);
  // #2612: the replays that cannot play come last.
  await expect(frame.locator('#replays-list article:first-child ~ article[data-unplayable]')).toHaveCount(2);
  await expect(frame.locator('#replays-list article[data-unplayable] button:visible')).toHaveText(['Löschen', 'Löschen']);
  frame = await openCase(page, 'replays-list', { query: pristine });
  await frame.locator('[data-replay-open]').first().click();
  await event(page, 'replays.open');
  // #2883: the whole picture plays too.
  const opened = page.locator('#events li', { hasText: 'replays.open' }), before = await opened.count();
  await frame.locator('.rp-pic').first().click();
  await expect(opened).toHaveCount(before + 1);
  await frame.locator('#rp-more-0').click();
  await frame.locator('#rp-del-0').click();
  await expect(frame.locator('#rp-del-0-go')).toBeDisabled();
  await frame.locator('#rp-del-0-cancel').click();
  await expect(frame.locator('#rp-more-0')).toBeFocused();
  await expect(frame.locator('#rp-del-0')).toBeHidden();
  await expect(page.locator('#events li', { hasText: 'replays.remove' })).toHaveCount(0);
  frame = await openCase(page, 'replays-empty', { query: pristine });
  await expect(frame.locator('#replays-list p')).toBeVisible();
});

test('replays: share asks first, a server refusal is a toast, a denied clipboard keeps the link, nothing reaches the network or the real clipboard', async ({ page }) => {
  const escaped: string[] = [];
  page.on('request', request => { if (/\/api(?:\/|$)/.test(request.url())) escaped.push(request.url()); });
  const shares = page.locator('#events li', { hasText: 'replays.share' });
  // #2644: Share opens the panel and publishes nothing; Cancel returns to the list.
  let frame = await openCase(page, 'replays-share-denied', { query: pristine });
  await frame.locator('#rp-more-0').click(); await frame.locator('[data-replay-share]').first().click();
  await expect(frame.locator('#rp-share-text')).toBeVisible();
  await expect(frame.locator('#replays-list')).toBeHidden();
  await frame.locator('#rp-share-cancel').click();
  await expect(frame.locator('#rp-share')).toBeHidden();
  await expect(frame.locator('#rp-more-0')).toBeFocused();
  await expect(shares).toHaveCount(0);
  for (const id of ['replays-share-too-large', 'replays-share-try-later']) {
    frame = await openCase(page, id, { query: pristine });
    await frame.locator('#rp-more-0').click(); await frame.locator('[data-replay-share]').first().click();
    await frame.locator('#rp-share-go').click();
    await expect(frame.locator('#toast.show'), id).toBeVisible();
    await expect(frame.locator('#rp-share'), id).toBeHidden();
    await event(page, 'replays.share');
  }
  // The yes publishes once; the frame denies the clipboard, so the link stays on screen and each copy reuses it.
  await openCase(page, 'replays-share-denied', { query: pristine });
  frame = preview(page);
  // Counted from here: the event list may still hold the cases before.
  const denied = page.locator('#events li', { hasText: 'denied: "clipboard.writeText"' });
  const sharesBefore = await shares.count(), deniedBefore = await denied.count();
  await frame.locator('#rp-more-0').click(); await frame.locator('[data-replay-share]').first().click();
  await frame.locator('#rp-share-go').click();
  await expect(denied).toHaveCount(deniedBefore + 1);
  await expect(frame.locator('#rp-share-status')).toBeVisible();
  const link = await frame.locator('#rp-share-link').textContent();
  expect(link).toMatch(/\/replay\/r-ok$/);
  await frame.locator('#rp-share-copy').click();
  await expect(denied).toHaveCount(deniedBefore + 2);
  await expect(frame.locator('#rp-share-link')).toHaveText(link!);
  await expect(shares).toHaveCount(sharesBefore + 1);
  await frame.locator('#rp-share-done').click();
  await expect(frame.locator('#replays-list')).toBeVisible();
  expect(escaped).toEqual([]);
});

test('replay viewer: seek by timeline, keys and loading state', async ({ page }) => {
  const frame = await openCase(page, 'replay-viewer', { query: pristine });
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
  let frame = await openCase(page, 'online-lobby', { query: pristine });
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
  await expect(frame.locator('#ol-quick, #ol-ranked, #ol-leaderboard')).toHaveCount(0);
  // Quick-Match moved to the Online card of the play screen (#1426).
  frame = await openCase(page, 'online-card');
  await clickTile(frame, '#oc-quick');
  await event(page, 'online.quick');
});

test('online status: host starts the found match; a version failure offers reload', async ({ page }) => {
  let frame = await openCase(page, 'online-status-views', { query: pristine });
  await expect(frame.locator('#os-start')).toBeVisible();
  await frame.locator('#os-start').click();
  await event(page, 'online.start');
  frame = await openCase(page, 'online-status-failures');
  await expect(page.locator('#expectations li[data-state="version"]')).toHaveAttribute('data-status', 'pass');
  await expect(frame.locator('#os-reload')).toBeHidden();
});

test('online end: rematch asks once then waits', async ({ page }) => {
  const frame = await openCase(page, 'online-end', { query: pristine });
  await expect(frame.locator('#oe-rematch')).toBeEnabled();
  await frame.locator('#oe-rematch').click();
  await event(page, 'online.rematch');
  await expect(frame.locator('#oe-rematch')).toBeDisabled();
});

// #1661: the end board holds the keyboard while it is open: focus on its first action, Tab and Shift+Tab cycle through it and the toolbar.
async function phases(page: Page) {
  const frame = await openCase(page, 'online-match-phases', { query: pristine });
  const fixture = page.frames().find(f => f.url().includes('frame.html'))!;
  const phase = (name: string) => fixture.evaluate(n => window.__onlineOverlayFixture!.phase(n), name);
  // A control outside the board stands in for whatever had the focus when the match ended.
  await fixture.evaluate(() => { const b = document.createElement('button'); b.id = 'opener'; b.textContent = 'opener'; document.body.prepend(b); b.focus(); });
  return { frame, fixture, phase };
}

test('online end (#1661): after keyboard input focus moves to the first action, Tab stays inside the board, and goes back to the opener on close', async ({ page }) => {
  const { frame, fixture, phase } = await phases(page);
  await page.keyboard.press('Shift');   // the player last used the keyboard
  await phase('ended');
  await expect(frame.locator('#online-end')).toBeVisible();
  await expect(frame.locator('#oe-rematch')).toBeFocused();
  // Rematch and Leave (New room is hidden), then the folded match facts: the ends wrap both ways.
  await page.keyboard.press('Tab'); await expect(frame.locator('#oe-leave')).toBeFocused();
  await page.keyboard.press('Tab'); await expect(frame.locator('.go-facts-toggle')).toBeFocused();
  await page.keyboard.press('Tab'); await expect(frame.locator('#oe-rematch')).toBeFocused();
  await page.keyboard.press('Shift+Tab'); await expect(frame.locator('.go-facts-toggle')).toBeFocused();
  // A tap on the court behind drops the focus; the next Tab comes back into the board, not to the control behind it.
  await fixture.evaluate(() => (document.activeElement as HTMLElement).blur());
  await page.keyboard.press('Tab'); await expect(frame.locator('#oe-rematch')).toBeFocused();
  await phase('playing');
  await expect(frame.locator('#online-end')).toBeHidden();
  await expect(frame.locator('#opener')).toBeFocused();
  // An opener that is gone by then: the focus leaves the hidden board for the page, never stays on a hidden button.
  await phase('ended');
  await expect(frame.locator('#oe-rematch')).toBeFocused();
  await fixture.evaluate(() => document.getElementById('opener')!.remove());
  await phase('playing');
  expect(await fixture.evaluate(() => document.activeElement === document.body)).toBe(true);
});

test('online end (#1661): pointer input gets no automatic focus; a Tab still enters the board', async ({ page }) => {
  const { frame, fixture, phase } = await phases(page);
  await page.keyboard.press('Shift');
  // Then a pointer press (the fixture's backdrop covers the stand-in control, so the event is sent to it directly).
  await fixture.evaluate(() => document.getElementById('opener')!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })));
  await phase('ended');
  await expect(frame.locator('#online-end')).toBeVisible();
  await expect(frame.locator('#opener')).toBeFocused();
  // A tap on the court leaves the focus on the page; the first Tab goes into the board.
  await fixture.evaluate(() => (document.activeElement as HTMLElement).blur());
  await page.keyboard.press('Tab'); await expect(frame.locator('#oe-rematch')).toBeFocused();
});

test('online end (#1661): Tab reaches the toolbar gear and comes back into the board', async ({ page }) => {
  const { frame, fixture, phase } = await phases(page);
  // The production toolbar, mounted as the app mounts it over the court.
  await fixture.evaluate(async () => {
    const path = '/src/ui/components/app-controls.ts';
    const { mountAppControls } = await import(path);
    mountAppControls(document.body, { actions: { showSettings() {} } }).update({ visible: true });
  });
  await page.keyboard.press('Shift');
  await phase('ended');
  await expect(frame.locator('#oe-rematch')).toBeFocused();
  await page.keyboard.press('Tab'); await expect(frame.locator('#oe-leave')).toBeFocused();
  // After Leave the folded match facts, then the toolbar buttons (the pause button and the gear), then back to Rematch; Shift+Tab walks the same ring backwards.
  const focused = () => fixture.evaluate(() => document.activeElement?.id || (document.activeElement?.className ?? ''));
  const forward: string[] = [];
  for (let i = 0; i < 6 && (forward.at(-1) ?? '') !== 'oe-rematch'; i++) { await page.keyboard.press('Tab'); forward.push(await focused()); }
  expect(forward).toEqual(['go-facts-toggle', 'menubtn', 'settings-button', 'oe-rematch']);
  const back: string[] = [];
  for (let i = 0; i < 3; i++) { await page.keyboard.press('Shift+Tab'); back.push(await focused()); }
  expect(back).toEqual(['settings-button', 'menubtn', 'go-facts-toggle']);
});

test('online end (#1661): a menu layer over the ended board (settings, the pause card) keeps Tab; it never lands in the board', async ({ page }) => {
  const { frame, fixture, phase } = await phases(page);
  await page.keyboard.press('Shift');
  await phase('ended');
  await expect(frame.locator('#oe-rematch')).toBeFocused();
  await fixture.evaluate(() => window.__onlineOverlayFixture!.menu(true));
  const layer = frame.locator('#menu:not(.hidden) #m-pause:not([hidden])');
  await expect(layer).toBeVisible();
  await layer.locator('button:visible').first().focus();
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press('Tab');
    expect(await fixture.evaluate(() => !!document.activeElement?.closest('#online-end')), `Tab ${i + 1} stays out of the board`).toBe(false);
  }
  await page.keyboard.press('Shift+Tab');
  expect(await fixture.evaluate(() => !!document.activeElement?.closest('#online-end'))).toBe(false);
});

test('online end (#2783): Tab enters at Rematch and reaches Add friend last, though it comes first in the DOM', async ({ page }) => {
  const frame = await openCase(page, 'online-end-friend', { query: pristine });
  await expect(frame.locator('#oe-friend')).toBeEnabled();
  // Enter from the page: a start on a button would give the same cycle for either order.
  await frame.locator('#oe-rematch').focus();   // the keyboard goes to the frame
  await page.frames().find(f => f.url().includes('frame.html'))!.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  for (const control of ['#oe-rematch', '#oe-leave', '#oe-friend', '.go-facts-toggle', '#oe-rematch']) { await page.keyboard.press('Tab'); await expect(frame.locator(control)).toBeFocused(); }
});

test('online end (#1661): asking for a rematch disables the button and the focus moves on to Leave', async ({ page }) => {
  const frame = await openCase(page, 'online-end', { query: pristine });
  await frame.locator('#oe-rematch').focus();
  await page.keyboard.press('Enter');
  await event(page, 'online.rematch');
  await expect(frame.locator('#oe-rematch')).toBeDisabled();
  await expect(frame.locator('#oe-leave')).toBeFocused();
});

test('online pause: an eligible remote pause can be ended', async ({ page }) => {
  const frame = await openCase(page, 'online-pause-remote', { query: pristine });
  await expect(frame.locator('#op-end')).toBeEnabled();
  await frame.locator('#op-end').click();
  await event(page, 'online.endPause');
});

test('online quick bar: found match can be played', async ({ page }) => {
  const frame = await openCase(page, 'online-quick-bar', { query: pristine });
  await frame.locator('#oq-play').click({ force: true });
  await event(page, 'online.start');
});

test('frame sandbox allows form handlers but the CSP still blocks real form navigation', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', request => { if (/example\.com/.test(request.url())) requests.push(request.url()); });
  await openCase(page, 'account-session', { query: pristine });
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

test('995 admin account paging uses the production action and UUIDs fit a narrow screen', async ({ page }) => {
  const frame = await openCase(page, 'admin-accounts', { query: `${pristine}&width=390` });
  await expect(frame.locator('[data-account-row]')).toHaveCount(3);
  await expect(frame.locator('#admin-account-list')).not.toContainText('@');
  await frame.locator('#admin-accounts-next').click();
  await event(page, 'admin.loadAccounts: "fixture-cursor"');
  expect(await frame.locator('body').evaluate(el => el.scrollWidth <= innerWidth)).toBe(true);
});

// #1330: Ranked.
test('ranked: the Online card starts the search, signed out it opens sign-in; the status cases verify each visible text', async ({ page }) => {
  let frame = await openCase(page, 'online-card', { query: pristine });
  await expect(frame.locator('#oc-ranked')).toHaveText('Ranked');
  await expect(frame.locator('#oc-leaderboard')).toHaveCount(0);   // #2588: the leaderboard is the home icon
  await clickTile(frame, '#oc-ranked');
  await event(page, 'online.ranked');
  frame = await openCase(page, 'online-card-signed-out');
  await expect(frame.locator('#oc-ranked')).toHaveText('Für Ranked anmelden');
  await clickTile(frame, '#oc-ranked');
  await event(page, 'account.open');

  for (const [id, states] of [['online-card', ['default']], ['online-card-signed-out', ['signed-out']], ['online-card-accounts-off', ['accounts-off']], ['online-status-ranked', ['ranked-waiting', 'ranked-waiting-30', 'ranked-rated', 'ranked-unrated', 'ranked-rating-error']], ['online-status-failures', ['signin', 'ranked']], ['online-end', ['ranked-no-rematch']], ['online-end-ranked', ['ranked-again']]] as const) {
    await openCase(page, id);
    for (const state of states) {
      await expect(page.locator(`#expectations li[data-state="${state}"]`).first(), `${id}/${state}`).toBeVisible();
      await expect(page.locator(`#expectations li[data-state="${state}"]:not([data-status="pass"])`), `${id}/${state}`).toHaveCount(0);
    }
  }
});

test('ranked (#1425): after a ranked match, signed in, Nochmal Ranked leaves the pairing and starts a new ranked search', async ({ page }) => {
  const frame = await openCase(page, 'online-end-ranked', { query: pristine });
  await expect(frame.locator('#oe-rematch')).toBeEnabled();
  await expect(frame.locator('#oe-newroom')).toBeHidden();
  await frame.locator('#oe-rematch').click();
  await event(page, 'online.leave');
  await event(page, 'online.ranked');
  await expect(page.locator('#events li', { hasText: 'online.rematch' })).toHaveCount(0);
});

// #1426 T3: server unreachable.
test('unreachable: the card disables its three buttons and Retry clears the flag; the search failure offers Retry', async ({ page }) => {
  for (const [id, states] of [['online-card-unreachable', ['unreachable', 'retried']], ['online-card-offline', ['offline']], ['online-card-search-running', ['search-running']], ['online-status-failures', ['unreachable']]] as const) {
    await openCase(page, id);
    for (const state of states) {
      await expect(page.locator(`#expectations li[data-state="${state}"]`).first(), `${id}/${state}`).toBeVisible();
      await expect(page.locator(`#expectations li[data-state="${state}"]:not([data-status="pass"])`), `${id}/${state}`).toHaveCount(0);
    }
  }
  const frame = await openCase(page, 'online-card-unreachable', { query: pristine });
  await expect(frame.locator('#oc-quick')).toBeDisabled();
  await expect(frame.locator('#oc-status')).toHaveText('Server nicht erreichbar');
  await frame.locator('#oc-retry').click();
  await event(page, 'online.retryReach');
  await expect(frame.locator('#oc-quick')).toBeEnabled();
  await expect(frame.locator('#oc-quick')).toBeFocused();
});

test('ranked: from 30 s Quick match is a button the player presses; signing in opens the account screen', async ({ page }) => {
  // Without the case's acts the fixture is the 65 s search: the offer is there and does nothing until pressed.
  let frame = await openCase(page, 'online-status-ranked', { query: pristine });
  await expect(frame.locator('#os-title')).toHaveText('Suche einen Ranked-Gegner …');
  await expect(frame.locator('#os-detail')).toContainText('1:');
  await expect(frame.locator('#os-quick-instead')).toBeVisible();
  await expect(page.locator('#events li', { hasText: 'online.quick' })).toHaveCount(0);
  await frame.locator('#os-quick-instead').click();
  await event(page, 'online.quick');
  // The failures case ends on its last state, `signin`.
  frame = await openCase(page, 'online-status-failures');
  await expect(frame.locator('#os-title')).toHaveText('Für Ranked musst du angemeldet sein');
  await frame.locator('#os-signin').click();
  await event(page, 'account.open');
});


// #1632: inspect every tab directly, including each independently mounted state.
for (const [id, states] of Object.entries({
  'admin-tile': ['number', 'zero', 'unavailable', 'size', 'word'],
  'admin-connections': ['ready', 'limit-reached', 'fault', 'no-key', 'starting', 'own-limit-reached', 'own-fault', 'own-no-key', 'own-starting', 'own-only', 'no-relay', 'few-connections', 'small-amount', 'empty', 'all-reasons', 'other-reason', 'idle', 'loading', 'error', 'rate-limited', 'denied'],
  'admin-home': ['ready', 'loading', 'error', 'denied', 'unavailable'],
  'admin-system': ['ready', 'loading', 'error', 'denied', 'unavailable'],
  'admin-tracking': ['recorded', 'period-30', 'zero', 'loading', 'error', 'denied', 'unavailable', 'older-server'],
  'admin-accounts': ['ready', 'empty', 'last-page', 'idle', 'loading', 'error', 'denied'],
  'admin-figures': ['accounts', 'devices', 'storage', 'rooms', 'unavailable-value'],
})) {
  test(`1632 admin: ${id} verifies each direct state`, async ({ page }) => {
    const { openVerifiedFrame } = await import('./verified-frame');
    for (const state of states) await openVerifiedFrame(page, id, state);
  });
}
for (const [width, height] of [[1280, 800], [768, 1024], [320, 568], [844, 390]]) {
  test(`1632 admin: all tabs fit ${width}x${height}`, async ({ page }, info) => {
    await page.setViewportSize({ width, height });
    const { openVerifiedFrame } = await import('./verified-frame');
    await openVerifiedFrame(page, 'admin-home', 'ready');
    await expect(page.locator('#m-title')).toHaveText('Admin');
    for (const tab of ['home', 'statistics', 'accounts', 'connections', 'system']) {
      await page.locator(`#admin-tab-${tab}`).click();
      await expect(page.locator(`#admin-tab-${tab}`)).toHaveAttribute('aria-selected', 'true');
      expect(await page.evaluate(() => document.body.scrollWidth <= innerWidth)).toBe(true);
      if (tab === 'accounts') {
        const uuid = await page.locator('[data-account-row] dt').first().evaluate(el => ({ height: el.getBoundingClientRect().height / (Number.parseFloat(getComputedStyle(document.body).getPropertyValue('--ui-scale')) || 1), line: parseFloat(getComputedStyle(el).lineHeight) }));   // the height in the menu's own lengths (#2584)
        expect(uuid.height).toBeLessThanOrEqual(uuid.line + 1);
      }
      const close = await page.locator('#admin-back').boundingBox();
      expect(close!.x).toBeGreaterThanOrEqual(0);
      expect(close!.x + close!.width).toBeLessThanOrEqual(width);
      expect(close!.y).toBeGreaterThanOrEqual(0);
      expect(close!.y + close!.height).toBeLessThanOrEqual(height);
      await page.screenshot({ path: info.outputPath(`admin-${tab}-${width}x${height}.png`), animations: 'disabled' });
      const tabs = await page.locator('#admin-tabs').boundingBox();
      expect(tabs!.x).toBeGreaterThanOrEqual(0);
      expect(tabs!.x + tabs!.width).toBeLessThanOrEqual(width);
    }
  });
}

test('1632 admin: all eight locales render every tab without missing translations', async ({ page }) => {
  for (const locale of ['de', 'en', 'da', 'es', 'fr', 'it', 'pl', 'tr']) {
    const frame = await openCase(page, 'admin-home', { query: `${pristine}&locale=${locale}&viewport=390x844` });
    for (const tab of ['home', 'statistics', 'accounts', 'connections', 'system']) {
      await frame.locator(`#admin-tab-${tab}`).click();
      await expect(frame.locator('#m-admin')).not.toContainText(/admin\./);
    }
  }
});

for (const [width, height, touch] of [[1280, 800, false], [768, 1024, true], [320, 568, true], [390, 844, true], [844, 390, true]] as const) {
  test(`1632 admin: control heights ${width}x${height} touch=${touch}`, async ({ browser }, info) => {
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch });
    try {
      const page = await context.newPage();
      const { openVerifiedFrame } = await import('./verified-frame');
      await openVerifiedFrame(page, 'admin-home', 'ready');
      // --ctl-h is rem since #1801, and a custom property reports its specified unit: resolve it to px through a probe that uses it.
      const controlHeight = await page.locator('#m-admin').evaluate(el => {
        const probe = el.appendChild(document.createElement('div'));
        probe.style.cssText = 'position:absolute;height:var(--ctl-h)';
        const px = probe.getBoundingClientRect().height;
        probe.remove();
        return px;
      });
      await page.locator('#admin-tab-statistics').click();
      const heights = await page.locator('#admin-refresh, #admin-period-7, #admin-period-30').evaluateAll(buttons =>
        buttons.map(button => ({ id: button.id, height: button.getBoundingClientRect().height })));
      const { writeFile } = await import('node:fs/promises');
      const measurement = info.outputPath('admin-control-heights.json');
      await writeFile(measurement, JSON.stringify({ width, height, touch, heights }));
      await info.attach('admin-control-heights', { path: measurement, contentType: 'application/json' });
      for (const control of heights) expect(control.height, control.id).toBe(controlHeight);
    } finally { await context.close(); }
  });
}

test('online-lobby keeps separate rule drafts and emits the selected room rules', async ({ page }) => {
  const frame = await openCase(page, 'online-lobby', { query: pristine });
  const sets = frame.locator('#ol-sets').getByRole('button', { name: 'Best of 5' });
  await sets.focus(); await sets.press('Enter');
  await expect(sets).toBeFocused();
  await expect(sets).toHaveAttribute('aria-pressed', 'true');
  await frame.locator('#ol-rules button').last().click();
  const custom = frame.locator('#ol-custom');
  await expect(custom.getByRole('combobox', { includeHidden: true })).toHaveCount(12);
  await expect(custom.locator('.strip-opt')).toHaveCount(5);
  await expect(custom.locator('.swt')).toHaveCount(3);
  await expect(frame.locator('#ol-go > #reset-olcu-')).toBeVisible();
  const points = custom.getByRole('combobox', { name: /Punkte/ });
  await points.focus(); await points.press('Enter'); await points.press('Home'); await points.press('Enter');
  await expect(points).toContainText('bis 5');
  await points.press('Enter'); await points.press('Escape');
  await expect(points).toHaveAttribute('aria-expanded', 'false');
  await expect(frame.locator('#m-online')).toBeVisible();
  await frame.locator('#ol-rules button').first().click();
  await expect(sets).toHaveAttribute('aria-pressed', 'true');
  await frame.locator('#ol-rules button').last().click();
  await expect(custom.getByRole('combobox', { name: /Punkte/ })).toContainText('bis 5');
  // Keyboard, not a click: with seventeen custom rows the button lies below the catalog page's own viewport.
  await frame.locator('#ol-create').press('Enter');
  await event(page, /online.host:.*"setsMode":5.*"on":true.*"points":5/);
});

// Shared custom editor: dropdowns align within a tab and never cover their label.
for (const locale of ['de', 'en', 'da', 'es', 'fr', 'it', 'pl', 'tr']) for (const viewport of ['1280x800', '844x390', '390x844', '320x568']) {
  test(`online-lobby: rule dropdowns align within each tab (${locale} ${viewport})`, async ({ page }) => {
    const frame = await openCase(page, 'online-lobby', { query: `${pristine}&locale=${locale}&viewport=${viewport}` });
    await frame.locator('#ol-rules button').last().click();
    const root = frame.locator('#rules-olcu-');
    let total = 0;
    for (const tab of await root.getByRole('tab').all()) {
      await tab.click();
      const rows = await root.locator('[role=tabpanel]:visible .row').evaluateAll(els => els.flatMap(row => {
        const box = row.querySelector('[role=combobox]');
        if (!box) return [];
        const label = row.querySelector('.row-name')!.getBoundingClientRect(), control = box.getBoundingClientRect();
        return [{ left: control.left, width: control.width, labelRight: label.right, labelBottom: label.bottom, top: control.top }];
      }));
      total += rows.length;
      for (const row of rows) {
        expect(row.left).toBeCloseTo(rows[0].left, 0);
        expect(row.width).toBeCloseTo(rows[0].width, 0);
        expect(row.left >= row.labelRight || row.top >= row.labelBottom, 'the control stands beside or below its label').toBe(true);
      }
    }
    expect(total).toBe(12);
  });
}

declare global {
  interface Window { __onlineOverlayFixture?: { phase(name: string): void; menu(open: boolean): void } }
}

for (const [locale, messages] of Object.entries({ de: deAccount, en: enAccount, es: esAccount, it: itAccount, pl: plAccount, fr: frAccount, tr: trAccount, da: daAccount })) {
  for (const width of [320, 1280]) {
    test(`account-session tagged row and copy failure in ${locale} at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await openVerifiedFrame(page, 'account-session', 'tagged', 'noon', { locale });
      const tag = page.locator('#account-tag-value'), copy = page.locator('#account-tag-copy');
      await expect(tag).toHaveText('Ada#4821');
      await expect(copy).toHaveAccessibleName(/.+/);
      expect(await tag.evaluate(el => getComputedStyle(el).fontVariantNumeric)).toBe('tabular-nums');
      expect(await tag.evaluate(el => {
        const range = document.createRange(); range.selectNodeContents(el);
        return range.getClientRects().length;
      }), 'a short tag stays on one line').toBe(1);
      const row = page.locator('#account-tag');
      expect(await row.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
      await copy.focus(); await copy.press('Enter');
      // The library denies the real clipboard; exact writes and success use a stub in the unit test.
      await expect(page.locator('#toast .tt')).toHaveText(messages['account.tag.copyFailed']);
      await row.screenshot({ path: test.info().outputPath(`tag-${locale}-${width}.png`) });
      await openVerifiedFrame(page, 'account-session', 'tagged-chosen', 'noon', { locale });
      await expect(tag).toHaveText('Bo#4821');
      await copy.click();
      await expect(page.locator('#toast .tt')).toHaveText(messages['account.tag.copyFailed']);
    });
  }
}


for (const state of ['not-found', 'full', 'no-direct', 'version', 'closed', 'room-expired', 'queue-full', 'nobody', 'other', 'event-expired', 'event-unavailable', 'ranked', 'unreachable', 'signin']) {
  test(`online failure ${state} offers exactly one primary recovery (#2311)`, async ({ page }) => {
    await openVerifiedFrame(page, 'online-status-failures', state);
    await expect(page.locator('#os-title')).not.toBeEmpty();
    await expect(page.locator('#os-actions button.primary:visible')).toHaveCount(1);
    await expect(page.locator('#os-actions button:visible').first()).toBeEnabled();
  });
}

for (const [state, selector, action] of [
  ['no-direct', '#os-retry', 'online.retry'],
  ['nobody', '#os-bot', 'online.playBotWhileWaiting'],
  ['full', '#os-quick-instead', 'online.quick'],
]) {
  test(`online failure ${state} runs its recovery action (#2311)`, async ({ page }) => {
    await page.addInitScript(() => window.addEventListener('message', e => {
      if (e.data?.channel === 'wb-ui-library' && e.data.type === 'event') Reflect.set(window, '__lastOnlineAction', e.data.event.name);
    }));
    await openVerifiedFrame(page, 'online-status-failures', state);
    await page.locator(selector).click();
    await expect.poll(() => page.evaluate(() => Reflect.get(window, '__lastOnlineAction'))).toBe(action);
  });
}


for (const state of ['private-waiting', 'private-connecting', 'private-found', 'private-found-guest']) for (const locale of ['de', 'en']) for (const width of [360, 1280]) {
  test(`2328 private challenge status ${state} stays plain (${locale} ${width})`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await openVerifiedFrame(page, 'online-status-views', state, 'noon', { locale });
    await expect(page.locator('#os-title')).toBeVisible();
    for (const id of ['os-code', 'os-invite', 'os-start']) await expect(page.locator(`#${id}`)).toBeHidden();
    const board = page.locator('#cardwrap');
    const box = (await board.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(width);
    // The close X intentionally overhangs the frame; horizontal content fit belongs to the scrolling card.
    expect(await page.locator('#m-online-status').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    const close = (await page.locator('#os-back').boundingBox())!;
    expect(close.x).toBeGreaterThanOrEqual(0); expect(close.x + close.width).toBeLessThanOrEqual(width);
    expect(close.y).toBeGreaterThanOrEqual(0); expect(close.y + close.height).toBeLessThanOrEqual(800);
    await page.screenshot({ path: test.info().outputPath(`private-status-${state}-${locale}-${width}.png`), animations: 'disabled' });
  });
}
