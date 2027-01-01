import { clickTile } from '../support/play-panel';
import { readdirSync } from 'node:fs';
import { seedPage } from './boot-page';
import { expect, test, type Page } from '../support/test';
import { PRESETS } from './presets';
import { settleHome } from './menu-entry';
import { expectBooted } from './wait-for-state';
import { installMenuPad } from '../support/menu-pad';
import { NEWS, newestFirst } from '../../src/data/news';
import { PART_FILES } from '../../src/render/skins/part-files';
import { readNewsText } from '../news-posts';

test.use({ locale: 'de-DE' });

// Inventory, stats, replays and other late screens are fetched when first opened (#1878).
const INVENTORY_SCREEN = '**/assets/inventory-*.js';

async function boot(page: Page, query = '') {
  await seedPage(page, { preset: PRESETS.playerGold });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  // Test builds mount the late screens before the menu; `wblazy` keeps them to their first open, as in production before idle.
  await page.goto(`/dist/index.html?wblazy=1${query}`);
  await settleHome(page);
}

test('a late screen keeps the menu on show while it loads, then opens translated @desktop', async ({ page }) => {
  await boot(page);
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  let requested = false;
  await page.route(INVENTORY_SCREEN, async route => { requested = true; await held; await route.continue(); });
  await page.locator('#m-inv1').click();
  await expect.poll(() => requested).toBe(true);
  // No blank card while the module is on its way: the home screen stays.
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
  await expect(page.locator('#m-inventory')).toHaveCount(0);
  release();
  await expect(page.locator('#m-inventory')).toBeVisible();
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', true);
  const label = await page.locator('#m-inventory').getAttribute('aria-label') ?? '';
  const text = await page.locator('#m-inventory').innerText();
  expect(`${label} ${text}`).not.toMatch(/\bscreens\.[a-zA-Z]+\.[a-zA-Z]/);
});

test('a screen that fails to load says so, and the retry button of the notice tries again @desktop', async ({ page }, info) => {
  // WebKit keeps the aborted module for the page and, under Playwright, even across the reload the app does on a repeated failure.
  test.skip(info.project.name.startsWith('webkit'), 'WebKit keeps a failed module import');
  await boot(page);
  await page.route(INVENTORY_SCREEN, route => route.abort('internetdisconnected'));
  await page.locator('#m-inv1').click();
  const notice = page.locator('.toast-item', { hasText: 'Diese Ansicht konnte nicht laden' });
  await expect(notice).toBeVisible();
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
  await page.unroute(INVENTORY_SCREEN);
  // #2646: the retry is the notice's own button; one tap on it tries again.
  await notice.locator('.toast-action').click();
  await expect(page.locator('#m-inventory')).toBeVisible();
});

// The styles of the late screens (#3046) come in one file; a screen never opens without them, not even after a failed fetch.
const LATE_STYLES = /\/assets\/late-[\w-]{8}\.js$/;
test('a late screen waits for its styles, and the retry after a failed fetch brings them @desktop', async ({ page }, info) => {
  test.skip(info.project.name.startsWith('webkit'), 'WebKit keeps a failed module import');
  expect(readdirSync('dist/assets').filter(f => LATE_STYLES.test(`/assets/${f}`))).toHaveLength(1);
  await boot(page);
  let asked = 0;
  await page.route(LATE_STYLES, route => { asked++; return route.abort('internetdisconnected'); });
  await page.evaluate(() => { location.hash = '#/career'; });
  const notice = page.locator('.toast-item', { hasText: 'Diese Ansicht konnte nicht laden' });
  await expect(notice).toBeVisible();
  expect(asked).toBe(1);
  await expect(page.locator('#m-career')).toHaveCount(0);
  await page.unroute(LATE_STYLES);
  await notice.locator('.toast-action').click();
  await expect(page.locator('#m-career')).toBeVisible();
  await expect(page.locator('.career-opp').first()).toHaveCSS('display', 'grid');
});

// Goals and the wardrobe have a second sheet (#3260). A press right after the start, on a slow line, shows the screen only with it.
const COLLECTION_STYLES = /\/assets\/late-collection-[\w-]{8}\.js$/;
for (const { name, button, screen, part, display } of [
  { name: 'the wardrobe', button: '#m-inv1', screen: '#m-inventory', part: '.inv-tile', display: 'flex' },
  { name: 'Goals', button: '#m-quests', screen: '#m-quests-screen', part: '.quest-main', display: 'grid' },
]) {
  test(`a press on ${name} right after the start waits for its styles @desktop`, async ({ page }) => {
    expect(readdirSync('dist/assets').filter(f => COLLECTION_STYLES.test(`/assets/${f}`))).toHaveLength(1);
    let release!: () => void;
    const held = new Promise<void>(resolve => { release = resolve; });
    let requested = false;
    await page.route(COLLECTION_STYLES, async route => { requested = true; await held; await route.continue(); });
    await boot(page);
    await page.locator(button).click();
    await expect.poll(() => requested).toBe(true);
    await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
    await expect(page.locator(screen)).toHaveCount(0);
    release();
    await expect(page.locator(screen)).toBeVisible();
    await expect(page.locator(part).first()).toHaveCSS('display', display);
  });
}

// The game view (#2088): match-only code in its own chunk, fetched with the first match when the idle prefetch has not run.
// `game-view-[hash].js` only: the loader chunk `game-view-load-*.js` must not match.
const GAME_VIEW = /\/assets\/game-view-[\w-]{8}\.js$/;
async function startBotMatch(page: Page, keyboard = false, mode: 'bot' | 'bots' = 'bot') {
  await page.click('#m-playbig');
  await clickTile(page, `.modebtn[data-mode="${mode}"]`);
  await expect(page.locator('#m-step2')).toHaveJSProperty('hidden', false);
  if (keyboard) {
    await page.locator('#m-play').focus();
    await page.keyboard.press('Enter');
  } else await page.click('#m-play');
}

test('the first match waits for the game view behind the start wait, then starts @desktop', async ({ page }) => {
  await boot(page);
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  let requested = false;
  await page.route(GAME_VIEW, async route => { requested = true; await held; await route.continue(); });
  await startBotMatch(page);
  await expect.poll(() => requested).toBe(true);
  await expect(page.locator('#start-wait')).toHaveJSProperty('hidden', false);
  await expect(page.locator('#menu')).not.toHaveClass(/hidden/);
  release();
  await expect(page.locator('#menu')).toHaveClass(/hidden/);
  await expect(page.locator('#start-wait')).toHaveJSProperty('hidden', true);
});

test('a game view that fails to load says so, and the retry button of the notice starts the match @desktop', async ({ page }, info) => {
  test.skip(info.project.name.startsWith('webkit'), 'WebKit keeps a failed module import');
  await boot(page);
  await page.route(GAME_VIEW, route => route.abort('internetdisconnected'));
  await startBotMatch(page);
  const notice = page.locator('.toast-item', { hasText: 'Diese Ansicht konnte nicht laden' });
  await expect(notice).toBeVisible();
  await expect(page.locator('#start-wait')).toHaveJSProperty('hidden', true);
  await expect(page.locator('#menu')).not.toHaveClass(/hidden/);
  await page.unroute(GAME_VIEW);
  await notice.locator('.toast-action').click();
  await expect(page.locator('#menu')).toHaveClass(/hidden/);
});

// #2089: the Settings card draws its tab row at once; the Input tab's bindings panel is fetched when the player first opens it (#2589).
test('the Settings Input tab fetches its bindings panel when the button first opens it, the card and tab row draw at once @desktop', async ({ page }) => {
  await boot(page);
  let requested = false;
  await page.route('**/assets/settings-bindings-*.js', async route => { requested = true; await route.continue(); });
  await page.locator('#settings-button').click();
  await expect(page.locator('#m-settings')).toBeVisible();
  await expect(page.locator('#settings-tab-general')).toBeVisible();
  await expect(page.locator('#settings-tab-input')).toBeVisible();
  await expect(page.locator('#settings-bindings > *')).toHaveCount(0);
  expect(requested).toBe(false);
  await page.locator('#settings-tab-input').click();
  await expect(page.locator('#settings-bindings-toggle')).toBeVisible();
  await expect(page.locator('#settings-bindings > *')).toHaveCount(0);
  expect(requested).toBe(false);
  await page.locator('#settings-bindings-toggle').click();
  await expect.poll(() => requested).toBe(true);
  await expect(page.locator('#settings-bindings > *').first()).toBeVisible();
});

// #2089: each news post's text is its own chunk per language, fetched when that post is shown, in the shown language only.
test('news and career screens load on their first open; a post fetches its own text in the page language only @desktop', async ({ page }) => {
  await boot(page);
  const fetched: string[] = [];
  page.on('request', request => {
    const name = /\/assets\/([\w.-]+)-[\w-]{8}\.js$/.exec(request.url())?.[1];
    if (name && (/^news/.test(name) || /\.(de|en)$/.test(name))) fetched.push(name);
  });
  const newest = newestFirst(NEWS)[0], older = newestFirst(NEWS)[1];
  await expect(page.locator('#m-news')).toHaveCount(0);
  expect(fetched).toEqual([]);
  await page.locator('#m-news-icon').click();
  await expect(page.locator('#m-news-headline')).toHaveText(readNewsText(newest.id, 'de').headline);
  expect(fetched.sort()).toEqual(['news', 'news-text', `${newest.id}.de`].sort());
  await page.locator('#m-news-prev').click();
  await expect(page.locator('#m-news-headline')).toHaveText(readNewsText(older.id, 'de').headline);
  expect(fetched.filter(name => /\.(de|en)$/.test(name))).toEqual([`${newest.id}.de`, `${older.id}.de`]);
  await page.goto('/dist/index.html?wblazy=1#/news/hello-world');
  await expectBooted(page, '#m-news');
  await expect(page.locator('#m-news-headline')).toHaveText(readNewsText('hello-world', 'de').headline);
  await page.goto('/dist/index.html?wblazy=1#/news/no-such-post');
  await expectBooted(page, '#m-notfound');
  await page.goto('/dist/index.html?wblazy=1#/career');
  await expectBooted(page, '#m-career');
});

for (const way of ['Cancel', 'Escape', 'pad B', 'pad A'] as const) test(`the match-start wait cancels through ${way} and ignores the late game view @desktop`, async ({ page }) => {
  const pad = await installMenuPad(page);
  await boot(page);
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  let requested = false;
  await page.route(GAME_VIEW, async route => { requested = true; await held; await route.continue(); });
  await startBotMatch(page, true);
  await expect.poll(() => requested).toBe(true);
  const cancel = page.locator('#start-wait-cancel');
  await expect(cancel).toBeVisible();
  await expect(cancel).toBeFocused();
  if (way === 'Cancel') await cancel.click();
  else if (way === 'Escape') await page.keyboard.press('Escape');
  else await pad.tap(way === 'pad B' ? 1 : 0);
  await expect(page.locator('#start-wait')).toHaveJSProperty('hidden', true);
  await expect(page.locator('#m-step2')).toHaveJSProperty('hidden', false);
  await expect(page.locator('#m-play')).toBeFocused();
  const arrived = page.waitForResponse(GAME_VIEW);
  release(); await (await arrived).finished();
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  await expect(page.locator('#menu')).not.toHaveClass(/hidden/);
  await expect(page.locator('#m-step2')).toHaveJSProperty('hidden', false);
});

// #2951: Settings, Account and the match setup are fetched after the start, and so are the texts of all late screens.
const LATE_TEXTS = /\/assets\/lang-\w+-late-[\w-]{8}\.js$/, SETTINGS = /\/assets\/settings-[\w-]{8}\.js$/;
/** Holds every request for `url` until the returned function runs. */
async function hold(page: Page, url: RegExp): Promise<{ asked(): boolean; release(): void }> {
  let release!: () => void, asked = false;
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.route(url, async route => { asked = true; await held; await route.continue(); });
  return { asked: () => asked, release };
}
for (const [name, url] of [['card', SETTINGS], ['texts', LATE_TEXTS]] as const) {
  test(`Settings keeps the menu on show until its ${name} arrived, then opens in the page language @desktop`, async ({ page }) => {
    await boot(page);
    const part = await hold(page, url);
    await page.locator('#settings-button').click();
    await expect.poll(part.asked).toBe(true);
    await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
    await expect(page.locator('#m-settings')).toHaveCount(0);
    part.release();
    await expect(page.locator('#m-settings')).toBeVisible();
    await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', true);
    await expect(page.locator('#settings-tab-general')).toBeFocused();
    expect(await page.locator('#m-settings').innerText()).not.toMatch(/\b(screens|menu|account)\.[a-zA-Z]+/);
  });
}

test('the home screen draws its choices when it opens, not when a late text arrives during the boot @desktop', async ({ page }) => {
  const preset = { ...PRESETS.playerGold }, settings = JSON.parse(preset['bv.settings']!);
  preset['bv.settings'] = JSON.stringify({ ...settings, lastPlayedMode: 'career', playCounts: { ...settings.playCounts, career: 1 } });
  await seedPage(page, { preset });
  // Without `wblazy` the start waits for every screen's code, so the held one keeps the boot open.
  const code = await hold(page, /\/assets\/career-[\w-]{8}\.js$/), texts = page.waitForResponse(LATE_TEXTS);
  await page.goto('/dist/index.html', { waitUntil: 'commit' });
  await (await texts).finished();
  await page.evaluate(() => new Promise<void>(done => { requestAnimationFrame(() => requestAnimationFrame(() => done())); }));
  const again = page.locator('#m-again');
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', true);
  await expect(again).toHaveJSProperty('hidden', true);
  code.release();
  await expect(again).toHaveJSProperty('hidden', false);
  await again.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#menu')).toHaveClass(/\bhidden\b/);   // the next opponent's match starts (#3080)
});

test('the play list stays on show until the match setup is there @desktop', async ({ page }) => {
  await boot(page);
  const part = await hold(page, /\/assets\/match-setup-[\w-]{8}\.js$/);
  await page.click('#m-playbig');
  await clickTile(page, '.modebtn[data-mode="bot"]');
  await expect.poll(part.asked).toBe(true);
  await expect(page.locator('#m-sub')).toHaveJSProperty('hidden', false);
  part.release();
  await expect(page.locator('#m-step2')).toBeVisible();
  await expect(page.locator('#m-sub')).toHaveJSProperty('hidden', true);
});

test('late texts that fail to load say so in the page language, and the retry opens the screen @desktop', async ({ page }, info) => {
  test.skip(info.project.name.startsWith('webkit'), 'WebKit keeps a failed module import');
  await boot(page);
  await page.route(LATE_TEXTS, route => route.abort('internetdisconnected'));
  await page.locator('#settings-button').click();
  const notice = page.locator('.toast-item', { hasText: 'Diese Ansicht konnte nicht laden' });
  await expect(notice).toBeVisible();
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
  await page.unroute(LATE_TEXTS);
  await notice.locator('.toast-action').click();
  await expect(page.locator('#m-settings')).toBeVisible();
});

// #3122: the names of goals and achievements are late texts too. The home screen needs none of them.
test('the home screen asks for no late text, and the Goals card opens with its texts @desktop', async ({ page }) => {
  const texts = await hold(page, LATE_TEXTS);
  await boot(page);
  await page.waitForTimeout(500);   // a missed text would ask at once
  expect(texts.asked()).toBe(false);
  await page.click('#m-quests');
  await expect.poll(texts.asked).toBe(true);
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
  await expect(page.locator('#m-quests-screen')).toHaveCount(0);
  texts.release();
  await expect(page.locator('#m-quests-screen')).toBeVisible();
  expect(await page.locator('#m-quests-screen').innerText()).not.toMatch(/\b(quests|ach|screens)\.[a-zA-Z]/);
});

const kickLogo = (page: Page) => page.evaluate(() => {
  for (let i = 0; i < 12; i++) document.getElementById('m-logo-ball')!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
});
test('an achievement unlocked on the home screen waits for its name @desktop', async ({ page }) => {
  const texts = await hold(page, LATE_TEXTS);
  await boot(page);
  await kickLogo(page);
  await expect.poll(texts.asked).toBe(true);
  await expect(page.locator('.toast-item')).toHaveCount(0);
  texts.release();
  await expect(page.locator('.toast-item', { hasText: 'Ballkind' })).toBeVisible();
});
test('an achievement unlocked without a connection shows no text key @desktop', async ({ page }) => {
  await page.route(LATE_TEXTS, route => route.abort('internetdisconnected'));
  await boot(page);
  await kickLogo(page);
  await expect(page.locator('.toast-item', { hasText: 'Ziele' })).toBeVisible();
  await expect(page.locator('.toast-item')).not.toContainText('ach.');
});

test('an address of a late card opens it before the menu shows @desktop', async ({ page }) => {
  await seedPage(page, { preset: PRESETS.playerGold });
  const part = await hold(page, SETTINGS);
  await page.goto('/dist/index.html?wblazy=1#/settings');
  await expect.poll(part.asked).toBe(true);
  await expect(page.locator('#boot-loading')).toBeVisible();
  part.release();
  await expectBooted(page, '#m-settings');
});

// #2980: the setup needs its bracket too. The address stays, and Back does not lead to a menu the player never saw.
for (const address of ['/play/tournament', '/tournament', '/match/tournament']) {
  test(`the address ${address} opens the tournament setup before the menu shows @desktop`, async ({ page }) => {
    await seedPage(page, { preset: PRESETS.playerGold });
    const part = await hold(page, /\/assets\/tournament-overlay-[\w-]{8}\.js$/);
    await page.goto(`/dist/index.html?wblazy=1#${address}`);
    const entries = await page.evaluate(() => history.length);
    await expect.poll(part.asked).toBe(true);
    await expect(page.locator('#boot-loading')).toBeVisible();
    expect(await page.evaluate(() => location.hash)).toBe(`#${address}`);
    part.release();
    await expectBooted(page, '#m-tour');
    expect(await page.evaluate(() => [location.hash, history.length])).toEqual(['#/play/tournament', entries]);
  });
}

test('an address of a late card whose texts fail starts the game, and the notice opens the card @desktop', async ({ page }, info) => {
  test.skip(info.project.name.startsWith('webkit'), 'WebKit keeps a failed module import');
  await seedPage(page, { preset: PRESETS.playerGold });
  await page.route(LATE_TEXTS, route => route.abort('internetdisconnected'));
  await page.goto('/dist/index.html?wblazy=1#/settings');
  const notice = page.locator('.toast-item .toast-action');
  await expect(notice).toBeVisible();
  await expect(page.locator('#boot-loading')).toBeHidden();
  await page.unroute(LATE_TEXTS);
  await notice.click();
  await expect(page.locator('#m-settings')).toBeVisible();
  expect(await page.locator('#m-settings').innerText()).not.toMatch(/\b(screens|menu|account)\.[a-zA-Z]+/);
});

test('a language chosen after a late screen opened brings its late texts along @desktop', async ({ page }) => {
  await boot(page);
  await page.locator('#settings-button').click();
  await page.locator('#c-lang [aria-haspopup]').click();
  await page.locator('#c-lang [role=option]', { hasText: 'Français' }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
  expect(await page.locator('#m-settings').innerText()).not.toMatch(/\b(screens|menu|account)\.[a-zA-Z]+/);
});

/**
 * Per side, whether the frame painted right now shows its outfit. A skin with a missing part paints as the default look, so the
 * canvas then stays the same when that side is given the default look. All paints happen in one task, on one frozen frame.
 */
const paintedOutfits = (page: Page): Promise<{ steady: boolean; shown: boolean[] }> => page.evaluate(() => {
  const debug = window.__wbDebug!, canvas = document.querySelector<HTMLCanvasElement>('canvas#c')!;
  const worn = debug.botLooks().map(look => look.skin), fallback = { id: 'bumps', parts: [] as string[] };
  const paint = (a: typeof fallback, b: typeof fallback): string => { debug.setSkins([a, b]); debug.paintScene(); return canvas.toDataURL(); };
  const both = paint(worn[0], worn[1]), again = paint(worn[0], worn[1]);
  const shown = [paint(fallback, worn[1]) !== both, paint(worn[0], fallback) !== both];
  debug.setSkins([worn[0], worn[1]]);
  return { steady: both === again, shown };
});

// #2648: a local match waits for the parts of its two outfits only. The debug bot draws from a fixed seed and never wears these.
const UNUSED_PART = /\/assets\/sharkhood-[\w-]{8}\.js$/;
test('a bot match starts in its full outfits while a part nobody wears cannot load @desktop', async ({ page }) => {
  const failed: string[] = [];
  await page.route(UNUSED_PART, route => { failed.push(route.request().url()); return route.abort('internetdisconnected'); });
  await boot(page, '&wbdebug=1');
  expect(failed.length).toBeGreaterThan(0);
  await startBotMatch(page);
  await expect(page.locator('#menu')).toHaveClass(/hidden/);
  await expect(page.locator('.toast-item', { hasText: 'Diese Ansicht konnte nicht laden' })).toHaveCount(0);
  expect(await paintedOutfits(page)).toEqual({ steady: true, shown: [true, true] });
  const looks = await page.evaluate(() => window.__wbDebug!.botLooks());
  expect(looks[1].skin.parts).not.toContain('sharkhood');
});

// Bot vs bot restarts itself with new random looks and has no wait there, so its first start needs every part.
test('a bot against bot match does not start while any part cannot load @desktop', async ({ page }) => {
  await page.route(UNUSED_PART, route => route.abort('internetdisconnected'));
  await boot(page, '&wbdebug=1');
  await startBotMatch(page, false, 'bots');
  await expect(page.locator('.toast-item', { hasText: 'Diese Ansicht konnte nicht laden' })).toBeVisible();
  await expect(page.locator('#menu')).not.toHaveClass(/hidden/);
});

// The fixed seed gives every fresh start the same bot. A first match tells what it wears, because each new item changes the draw.
// Without the file of one of these parts nothing starts, and the notice's retry starts the match against the same bot.
test('a worn part that cannot load stops the start with a notice, and its retry starts the match with that outfit @desktop', async ({ page, browser }, info) => {
  test.skip(info.project.name.startsWith('webkit'), 'WebKit keeps a failed module import');
  const first = await browser.newContext(), look = await first.newPage();
  await boot(look, '&wbdebug=1');
  await startBotMatch(look);
  await expect(look.locator('#menu')).toHaveClass(/hidden/);
  const [mine, bot] = await look.evaluate(() => window.__wbDebug!.botLooks().map(l => l.skin.parts));
  await first.close();
  const fileOf = (id: string): string | undefined => PART_FILES[id.split(':')[0]];
  const part = bot.find(id => fileOf(id) && !mine.some(own => fileOf(own) === fileOf(id)));
  expect(part, 'the bot wears a part with its own file').toBeDefined();
  const worn = new RegExp(`/assets/${fileOf(part!)}-[\\w-]{8}\\.js$`);
  await page.route(worn, route => route.abort('internetdisconnected'));
  await boot(page, '&wbdebug=1');
  await startBotMatch(page);
  const notice = page.locator('.toast-item', { hasText: 'Diese Ansicht konnte nicht laden' });
  await expect(notice).toBeVisible();
  await expect(page.locator('#menu')).not.toHaveClass(/hidden/);
  await page.unroute(worn);
  await notice.locator('.toast-action').click();
  await expect(page.locator('#menu')).toHaveClass(/hidden/);
  const looks = await page.evaluate(() => window.__wbDebug!.botLooks());
  expect(looks[1].skin.parts.includes(part!)).toBe(true);
  expect(await paintedOutfits(page)).toEqual({ steady: true, shown: [true, true] });
});

// #2980: the tournament setup and its bracket load together, so a run never waits for the bracket.
const TOURNAMENT = /\/assets\/tournament-(setup|overlay)-[\w-]{8}\.js$/;
for (const part of ['setup', 'overlay'] as const) {
  test(`the play list stays on show until the tournament ${part} is there, then the run starts at once @desktop`, async ({ page }) => {
    await boot(page);
    const late = await hold(page, new RegExp(`/assets/tournament-${part}-[\\w-]{8}\\.js$`));
    await page.click('#m-playbig');
    await clickTile(page, '.modebtn[data-mode="tournament"]');
    await expect.poll(late.asked).toBe(true);
    await expect(page.locator('#m-sub')).toHaveJSProperty('hidden', false);
    late.release();
    await expect(page.locator('#m-tour')).toBeVisible();
    await expect(page.locator('#m-sub')).toHaveJSProperty('hidden', true);
    await expect(page.locator('#t-players .slot:not(.add)')).toHaveCount(2);
    await expect(page.locator('#m-tour')).not.toContainText(/menu\.|screens\./);
    await page.click('#t-players .slot.add');   // a run needs three players
    await page.click('#t-start');
    await expect(page.locator('#tour')).toBeVisible();
    await page.locator('#t-dev-1').getByRole('button', { name: 'WASD' }).click();   // both players start on the mouse, which the game refuses
    await expect(page.locator('#t-go')).toBeEnabled();
    await expect(page.locator('#tour')).not.toContainText(/menu\.|screens\./);
  });
}

test('a tournament that fails to load says so, the retry opens it, and notices leave the court when its match starts @desktop', async ({ page }, info) => {
  test.skip(info.project.name.startsWith('webkit'), 'WebKit keeps a failed module import');
  await boot(page);
  await page.route(TOURNAMENT, route => route.abort('internetdisconnected'));
  await page.click('#m-playbig');
  await clickTile(page, '.modebtn[data-mode="tournament"]');
  const notice = page.locator('.toast-item', { hasText: 'Diese Ansicht konnte nicht laden' });
  await expect(notice).toBeVisible();
  await expect(page.locator('#m-sub')).toHaveJSProperty('hidden', false);
  await page.unroute(TOURNAMENT);
  await notice.locator('.toast-action').click();
  await expect(page.locator('#m-tour')).toBeVisible();
  await page.click('#t-players .slot.add');
  await page.click('#t-start');
  await expect(page.locator('#tour')).toBeVisible();
  await expect(page.locator('#toast')).toHaveJSProperty('hidden', false);
  await page.locator('#t-dev-1').getByRole('button', { name: 'WASD' }).click();   // both players start on the mouse, which the game refuses
  await page.click('#t-go');
  await expect(page.locator('#tour')).toBeHidden();
  await expect(page.locator('#toast')).toHaveJSProperty('hidden', true);
});

test('a bot match starts without the code of online matches @desktop', async ({ page }) => {
  // The code has files of its own; without them this test would pass with the code back in the match view.
  const files = readdirSync('dist/assets');
  for (const name of ['online-match-code', 'online-connection']) expect(files.filter(f => new RegExp(`^${name}-[\\w-]{8}\\.js$`).test(f))).toHaveLength(1);
  const asked: string[] = [];
  await page.route(/\/assets\/online-(match-code|connection)-[\w-]{8}\.js$/, route => { asked.push(route.request().url()); return route.abort('internetdisconnected'); });
  await boot(page);
  await startBotMatch(page);
  await expect(page.locator('#menu')).toHaveClass(/hidden/);
  expect(asked).toEqual([]);
});
