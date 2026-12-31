import { clickTile } from '../support/play-panel';
import { expect, test, type Page } from '@playwright/test';
import { linkedSaves } from './account-saves';
import { seedPage } from './boot-page';
import { openPlay, settleHome } from './menu-entry';
import { PRESETS, twoKontoDocs } from './presets';
import { finishAnimations } from './scenarios';
import { expectBooted } from './wait-for-state';
import { sessionJson, stubApi, type StubApi } from '../support/cloud-api';
import { installMenuPad } from '../support/menu-pad';

test.use({ locale: 'en-US' });

/** The home screen of a device with the profiles "Volker" (active) and "Gast"; `api` runs the build with accounts. */
async function boot(page: Page, api?: StubApi, preset: Record<string, string> = PRESETS.twoProfiles) {
  if (api) await stubApi(page, api);
  await seedPage(page, { preset });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/${api ? 'dist-cloud' : 'dist'}/index.html`);
  await settleHome(page);
}
const home = (page: Page) => expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
const saved = (page: Page) => page.evaluate(() => ({
  active: localStorage.getItem('bv.activeProfile'),
  names: (JSON.parse(localStorage.getItem('bv.identities')!) as { name: string }[]).map(p => p.name),
}));
const BEFORE = { active: 'prof0001', names: ['Volker', 'Gast'] };

test('two taps switch the profile and end on the home screen @desktop @mobile', async ({ page }) => {
  await boot(page);
  await page.click('#m-profile1');
  await expect(page.locator('#pm-me')).toContainText('Volker');
  await page.click('#pm-board [data-pick="prof0002"]');
  await expect(page.locator('#m-profiles')).toBeHidden();
  await home(page);
  await expect(page.locator('#m-profile1')).toContainText('Gast');
  await expect(page.locator('#m-profile1')).toBeFocused();
  await expect.poll(() => saved(page)).toEqual({ ...BEFORE, active: 'prof0002' });
  await page.click('#m-profile1');
  await expect(page.locator('#pm-me')).toContainText('Gast');
  await expect(page.locator('#pm-board [data-pick]')).toHaveCount(1);
  await expect(page.locator('#pm-board [data-pick="prof0001"]')).toContainText('Volker');
});

// #3080: on an upright phone the icon column stands where the card ends.
for (const [width, height] of [[390, 844], [320, 568]] as const) {
  test(`the open menu covers the icon column at ${width}x${height} @mobile`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await boot(page, {});
    await page.click('#m-profile1');
    await expect(page.locator('#pm-me')).toBeVisible();
    await finishAnimations(page);
    const onTop = await page.evaluate(() => {
      document.querySelector<HTMLElement>('#m-step1 .home-top')!.inert = false;   // the menu makes it inert, and a hit test skips that: here only the layers count
      const at = (id: string) => {
        const b = document.getElementById(id)!.getBoundingClientRect(), hit = document.elementsFromPoint(b.left + 4, b.top + b.height / 2).find(e => !e.closest('#toast'))!;
        return !b.width ? 'hidden' : hit.closest('#m-profiles') ? 'menu' : hit.closest('.home-top') ? 'top row' : `${hit.tagName}#${hit.id}.${hit.className}`;
      };
      return Object.fromEntries(['m-news-icon', 'm-replays1', 'm-gold'].map(id => [id, at(id)]));
    });
    expect(onTop).toEqual({ 'm-news-icon': 'menu', 'm-replays1': 'menu', 'm-gold': 'top row' });
  });
}

for (const build of ['dist', 'dist-cloud'] as const) {
  test(`a switch and an input choice survive an immediate reload while another tab holds the storage lock (${build}) @desktop`, async ({ page: other, context }) => {
    await other.goto('/dist/404.html');
    const page = await context.newPage();   // opened last: the tab in front, so its clicks get frames
    if (build === 'dist-cloud') await stubApi(page);
    await seedPage(page, { preset: PRESETS.twoProfiles, once: { storage: 'session', key: 'seeded' } });   // the reload keeps the settings
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(`/${build}/index.html`);
    await settleHome(page);
    await expect.poll(() => page.evaluate(() => navigator.locks.query().then(q => [...q.held!, ...q.pending!].filter(l => l.name === 'wobble-beach-storage').length))).toBe(0);
    await other.evaluate(() => new Promise<void>(held => {
      void navigator.locks.request('wobble-beach-storage', () => new Promise<void>(release => { Object.assign(window, { release }); held(); }));
    }));
    await page.click('#settings-button');
    await page.click('#settings-tab-input');
    const wasd = page.locator('#c-devs').getByRole('button', { name: /WASD/ });
    await expect(wasd).toHaveAttribute('aria-pressed', 'false');
    await wasd.click();
    await page.click('#m-settings-back');
    await page.click('#m-profile1');
    const reloaded = page.waitForEvent('domcontentloaded');
    await page.evaluate(() => { document.querySelector<HTMLElement>('#pm-board [data-pick="prof0002"]')!.click(); location.reload(); });
    await reloaded;
    await expect.poll(() => page.evaluate(() => navigator.locks.query().then(q => q.pending!.filter(l => l.name === 'wobble-beach-storage').length))).toBeGreaterThan(0);   // the new page waits
    expect((await saved(page)).active).toBe('prof0001');
    await other.evaluate(() => (window as unknown as { release(): void }).release());
    await settleHome(page);
    await expect(page.locator('#m-profile1')).toContainText('Gast');
    await expect.poll(() => saved(page)).toEqual({ ...BEFORE, active: 'prof0002' });
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('bv.settings')!).inputPreferences.choices['profile:prof0001'])).toEqual(['wasd']);
  });
}

test('New profile makes nothing until Create, then plays with it on the home screen @desktop @mobile', async ({ page }) => {
  await boot(page);
  for (const leave of ['X', 'Back'] as const) {
    await page.click('#m-profile1'); await page.click('#pm-new');
    await expect(page.locator('#np-name')).not.toHaveValue('');
    await page.fill('#np-name', 'Dropped');
    if (leave === 'X') await page.click('#np-back'); else await page.goBack();
    await home(page);
    expect(await saved(page), leave).toEqual(BEFORE);
  }
  await page.click('#m-profile1');
  await expect(page.locator('#pm-board [data-pick]')).toHaveCount(1);
  await page.click('#pm-new');
  await expect(page.locator('#np-name')).not.toHaveValue('Dropped');
  await page.fill('#np-name', 'Newcomer');
  await page.selectOption('#np-country', 'FR');
  expect(await saved(page)).toEqual(BEFORE);
  await page.click('#np-create');
  await home(page);
  await expect(page.locator('#m-profile1')).toContainText('Newcomer');
  await expect.poll(async () => (await saved(page)).names).toEqual(['Volker', 'Gast', 'Newcomer']);
  expect((await saved(page)).active).not.toBe(BEFORE.active);
});

const PANELS = [
  { name: 'My profile', path: ['#pm-me'], id: 'm-me', x: '#me-back', back: 'm-step1' },
  { name: 'Edit', path: ['#pm-me', '#me-edit'], id: 'm-profile', x: '#pf-back', back: 'm-me' },
  { name: 'New profile', path: ['#pm-new'], id: 'm-newprofile', x: '#np-back', back: 'm-step1' },
  { name: 'Account', path: ['#pm-account'], id: 'm-account', x: '#ac-back', back: 'm-step1' },
];
for (const panel of PANELS) test(`${panel.name}: browser Back and the X each go one step back @desktop @mobile`, async ({ page }) => {
  await boot(page, { session: null });
  for (const leave of ['X', 'Back'] as const) {
    await page.click('#m-profile1');
    for (const step of panel.path) await page.click(step);
    await expect(page.locator(`#${panel.id}`)).toBeVisible();
    if (leave === 'X') await page.click(panel.x); else await page.goBack();
    await expect(page.locator(`#${panel.id}`), leave).toBeHidden();
    await expect(page.locator(`#${panel.back}`), leave).toHaveJSProperty('hidden', false);
    if (panel.back === 'm-me') await page.click('#me-back');
    await home(page);
  }
});

test('keyboard only: the button opens the menu, a row switches, Escape closes and the focus returns @desktop', async ({ page, browserName }) => {
  await boot(page);
  const button = page.locator('#m-profile1'), other = page.locator('#pm-board [data-pick="prof0002"]');
  await button.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#pm-me')).toBeFocused();
  await expect(button).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Escape');
  await expect(page.locator('#m-profiles')).toBeHidden();
  await expect(button).toBeFocused();
  await expect(button).toHaveAttribute('aria-expanded', 'false');
  await page.keyboard.press('Enter');
  await expect(page.locator('#pm-me')).toBeFocused();
  await page.keyboard.press(browserName === 'webkit' ? 'Alt+Tab' : 'Tab');   // WebKit tabs to buttons only with Alt
  await expect(other).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(page.locator('#pm-me')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(other).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#m-profiles')).toBeHidden();
  await home(page);
  await expect(button).toContainText('Gast');
  await expect(button).toBeFocused();
  // A window from the menu gives the focus back to the button as well.
  await page.keyboard.press('Enter');
  await expect(page.locator('#pm-me')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#me-edit')).toBeFocused();
  await page.keyboard.press('Escape');
  await home(page);
  await expect(button).toBeFocused();
});

test('pad only: A opens the menu and switches, B goes one step back from the menu, My profile and Edit @desktop', async ({ page }) => {
  const pad = await installMenuPad(page);
  await boot(page);
  const button = page.locator('#m-profile1'), menu = page.locator('#pm-board');
  await button.focus();
  await pad.tap(0);
  await expect(menu).toBeVisible();
  await expect(page.locator('#pm-me')).toBeFocused();
  await pad.tap(1);
  await expect(menu).toBeHidden();
  await expect(button).toBeFocused();

  await pad.tap(0);
  await expect(page.locator('#pm-me')).toBeFocused();
  await pad.tap(0);
  await expect(page.locator('#me-edit')).toBeVisible();
  await page.locator('#me-edit').focus();
  await pad.tap(0);
  await expect(page.locator('#pf-back')).toBeVisible();
  await pad.tap(1);
  await expect(page.locator('#me-edit')).toBeVisible();
  await pad.tap(1);
  await home(page);

  await button.focus();
  await pad.tap(0);
  await expect(page.locator('#pm-me')).toBeFocused();
  await pad.tap(13);
  await expect(menu.locator('[data-pick]').filter({ hasText: 'Gast' })).toBeFocused();
  await pad.tap(0);
  await expect(menu).toBeHidden();
  await home(page);
  expect((await saved(page)).active).not.toBe(BEFORE.active);
});

test('leaderboard: Change opens Account at the visibility and Back returns to the leaderboard @desktop @mobile', async ({ page }) => {
  page.setDefaultTimeout(6000);
  const saves = linkedSaves(twoKontoDocs);
  await boot(page, { session: sessionJson({ accountId: 'acc1' }), answer: (route, path, request) => {
    if (path === '/api/leaderboard') return route.fulfill({ json: { top: [], me: { state: 'hidden', rating: 1500, games: 5, provisional: false }, asOf: 1, activeDays: 30, regional: [] } });
    if (path === '/api/account/board-entry') return route.fulfill({ json: { profileId: 'p1', name: 'Volker', country: 'DE', chosen: true, hidden: true, visibility: 'private', countryChangeAt: null } });
    return saves(route, path, request);
  } }, PRESETS.twoProfilesAccount);
  await page.click('#m-board1');
  for (const leave of ['X', 'Back'] as const) {
    await page.click('#lb-change');
    await expect(page.locator('#m-account')).toBeVisible();
    await expect(page.locator('#account-vis')).toBeInViewport();
    if (leave === 'X') await page.click('#ac-back'); else await page.goBack();
    await expect(page.locator('#m-leaderboard'), leave).toBeVisible();
    await expect(page.locator('#m-account'), leave).toBeHidden();
  }
  await page.click('#lb-back');
  await home(page);
});

for (const [path, id] of [['/profile/account', 'm-account'], ['/profile/invite', 'm-friends']] as const) {
  test(`the address ${path} opens ${id} @desktop @mobile`, async ({ page }) => {
    await stubApi(page, { session: sessionJson(), rest: 503 });
    await seedPage(page, { preset: PRESETS.player });
    await page.goto(`/dist-cloud/index.html#${path}`);
    await expectBooted(page, `#${id}`);
    await expect(page.locator(`#${id}`)).toBeVisible();
  });
}

test('a first load of the old invite address opens the Invite tab and reads the friends list @desktop @mobile', async ({ page }) => {
  // The read needs the device's own secret, so the device is linked.
  const saves = linkedSaves(twoKontoDocs);
  // The session answer is held back: Friends must not open, and read nothing, before the player is known.
  let release: () => void = () => {};
  const held = new Promise<void>(resolve => { release = resolve; });
  const session = async () => { await held; return sessionJson({ accountId: 'acc1' }); };
  let reads = 0;
  await stubApi(page, { session, rest: 503, answer: (route, path, request) => {
    if (path !== '/api/account/friends') return saves(route, path, request);
    reads++;
    return route.fulfill({ json: { friends: [{ publicId: 'AbCdEfGhIjKlMnOpQrSt-_', name: 'Ada', country: 'DE', level: 3, look: null }], incoming: [], outgoing: [], allowRequests: true, showStatus: true } });
  } });
  await seedPage(page, { preset: PRESETS.twoProfilesAccount });
  await page.goto('/dist-cloud/index.html#/profile/invite');
  await expectBooted(page, '#m-step1');
  await expect(page.locator('#m-friends')).toBeHidden();
  expect(reads).toBe(0);
  release();
  await expect(page.locator('#m-friends')).toBeVisible();
  await expect(page.locator('#fr-tab-invite')).toHaveAttribute('aria-selected', 'true');
  await page.locator('#fr-tab-friends').click();
  await expect(page.locator('#fr-list .fr-row')).toContainText('Ada');
  expect(reads).toBeGreaterThan(0);
});

test('a paused match cannot switch, add or delete a profile @desktop @mobile', async ({ page }) => {
  await seedPage(page, { preset: PRESETS.twoProfiles, clock: 'deterministic' });
  await page.goto('/dist/index.html?wbdebug=1');
  await page.evaluate(() => window.__tick(5));
  await finishAnimations(page);
  await openPlay(page); await clickTile(page, '.modebtn[data-mode="bot"]'); await page.click('#m-play');
  await page.evaluate(() => window.__tick(200));
  await page.click('#menubtn'); await finishAnimations(page);
  await expect(page.locator('#m-pause')).toHaveJSProperty('hidden', false);
  const before = await saved(page);
  // The editor over the paused match (through Settings) offers no delete.
  await page.click('#p-settings');
  await page.evaluate(() => { location.hash = '#/profile'; });
  await expect(page.locator('#m-profile')).toBeVisible();
  await expect(page.locator('#pf-name')).toBeVisible();
  await expect(page.locator('#pf-del')).toBeHidden();
  await page.click('#pf-back'); await page.click('#m-settings-back');
  await expect(page.locator('#m-pause')).toHaveJSProperty('hidden', false);
  // The home screen is behind the pause: press its controls directly, as nothing on the pause leads to them.
  await page.evaluate(() => {
    document.getElementById('m-profile1')!.click();
    document.querySelector<HTMLElement>('#pm-board [data-pick="prof0002"]')!.click();
  });
  expect(await saved(page), 'switch').toEqual(before);
  await page.evaluate(() => { document.getElementById('pm-new')!.click(); });
  await page.evaluate(() => { document.getElementById('np-create')!.click(); });
  expect(await saved(page), 'add').toEqual(before);
});
