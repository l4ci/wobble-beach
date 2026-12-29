import { seedPage } from './boot-page';
import { expect, test, type Page } from '@playwright/test';
import { createServer, type ViteDevServer } from 'vite';
import { join } from 'node:path';
import { playwrightPorts } from '../support/playwright-ports';
import { PRESETS } from './presets';
import { finishAnimations } from './scenarios';
import { BOOT_TIMEOUT_MS, expectBooted } from './wait-for-state';
import { openPlay, settleHome } from './menu-entry';
import { homeLayout } from './home-scene';
import { BALL_R0 } from '../../src/config/constants';
import { QUICK_ALTERNATIVES_MS } from '../../src/config/net';

let modulePort: number;

let server: ViteDevServer;

test.beforeAll(async ({}, info) => {
  modulePort = playwrightPorts('visual', process.env, info.config.workers).workerPort(info.parallelIndex);
  server = await createServer({
    cacheDir: join(import.meta.dirname, '__out__', `quest-vite-${process.env.ROTA_DB_SUFFIX ?? 'w2'}-${info.parallelIndex}`),
    server: { host: '127.0.0.1', port: modulePort, strictPort: true, hmr: false, watch: null },
    // The merge gate sets NODE_ENV=production; the fixture server still needs the test hook.
    define: { __WB_DEBUG_HOOK__: 'true' },
  });
  await server.listen();
});

test.afterAll(async () => {
  await server?.close();
});

async function boot(page: Page, purist = false) {
  await seedPage(page, { preset: PRESETS.player, missing: 'bv.identities', clock: 'deterministic' }, ({ purist }) => {
    const settings = JSON.parse(localStorage.getItem('bv.settings')!);
    localStorage.setItem('bv.settings', JSON.stringify({ ...settings, purist, lang: 'en' }));
  }, { purist });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`http://127.0.0.1:${modulePort}/?wbdebug=1`);
  await expectBooted(page);   // the module server answers slowly while a gate runs
  await page.evaluate(() => window.__tick(2));
  await finishAnimations(page);
}

async function stored(page: Page) {
  return page.evaluate(() => JSON.parse(localStorage.getItem('bv.stats.prof0001') ?? '{}'));
}
/** The quest entry is a labelled bottom-bar button with an open-count badge since the Lobby home (#1126). */
async function expectProfileQuestEntry(page: Page): Promise<void> {
  const opener = page.locator('#m-quests');
  await expect(opener).toBeVisible();
  await expect(page.locator('.home-nav #m-quests')).toHaveCount(1);
  const state = (await stored(page)).quests;
  const count = [...state.daily.quests, ...state.weekly.quests]
    .filter((quest: { progress: number; target: number }) => quest.progress < quest.target).length;
  const badge = page.locator('#m-quests-badge');
  await expect(opener).toHaveAccessibleName(new RegExp(`quest.*${count}`, 'i'));
  await expect(badge).toHaveText(String(count));
  await expect(opener.locator('.nav-label')).toHaveText('Quests');
  const b = (await opener.boundingBox())!, viewport = page.viewportSize()!;
  expect(b.x).toBeGreaterThanOrEqual(0);
  expect(b.x + b.width).toBeLessThanOrEqual(viewport.width);
  expect(b.y + b.height).toBeLessThanOrEqual(viewport.height);
}

async function startBot(page: Page) {
  await page.click('#m-playbig');
  await finishAnimations(page);
  await page.click('.modebtn[data-mode="bot"]');
  await finishAnimations(page);
  await page.click('#m-play');
  await page.evaluate(() => window.__tick(2));
}

// These run against the real app and repository. The library separately covers the complete presentation matrix.
test('quests persist their board and desktop progress across reload @desktop', async ({ page }, info) => {
  await boot(page);
  await expect(page.locator('#m-quest-card')).toHaveCount(0);   // the home quest card is gone (#1126)
  await expectProfileQuestEntry(page);
  const menuUrl = page.url();
  await page.locator('#m-quests').click();
  await expect(page.locator('#cardwrap #m-quests-screen')).toBeVisible();
  await expect(page.locator('#m-title')).toHaveText('Quests');
  await expect(page).toHaveURL(/#\/quests$/);
  expect(page.url()).not.toBe(menuUrl);
  await page.locator('#m-quests-screen [data-tab="daily"]').focus();
  await page.keyboard.press('ArrowUp');   // the close X sits at the panel corner, above the tabs
  await expect(page.locator('#quest-close')).toBeFocused();
  await page.locator('#quest-close').click();
  await expect(page.locator('#m-quests')).toBeFocused();
  await page.screenshot({ path: info.outputPath('quests-home-desktop.png') });
  const before = (await stored(page)).quests;
  expect(before.daily.quests).toHaveLength(3);
  expect(before.weekly.quests).toHaveLength(5);
  await page.reload();
  await finishAnimations(page);
  await expect(page.locator('#m-quests')).toBeVisible();
  expect((await stored(page)).quests).toEqual(before);
  await settleHome(page);
  await page.locator('#m-quests').click();
  await page.evaluate(() => { location.hash = '/play'; });
  await expect(page.locator('#m-sub')).toHaveJSProperty('hidden', false);
  await expect(page.locator('#m-title')).toHaveText('Wobble Beach');
  await page.goBack();
  await expect(page.locator('#m-quests-screen')).toBeVisible();
  await expect(page.locator('#m-title')).toHaveText('Quests');
  await page.goBack();
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
  await expect(page.locator('#m-quests')).toBeFocused();
});

test('quests mobile entry and pause sheet preserve focus and fit minimum phone @mobile', async ({ page }, info) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await boot(page);
  const opener = page.locator('#m-quests');
  await expect(opener).toBeVisible();
  await expect(opener).toHaveAccessibleName(/quest/i);
  await expectProfileQuestEntry(page);
  const b = (await opener.boundingBox())!;
  expect(b.x).toBeGreaterThanOrEqual(0);
  expect(b.x + b.width).toBeLessThanOrEqual(320);
  for (const selector of ['#settings-button', '#m-news-icon', '#m-replays1', '#m-profile1', '#m-playbig', '#m-inv1', '#m-ach1']) {
    for (const part of await page.locator(selector).all()) {
      const other = (await part.boundingBox())!;
      expect(b.x + b.width <= other.x || other.x + other.width <= b.x || b.y + b.height <= other.y || other.y + other.height <= b.y, `quest entry must clear ${selector}`).toBe(true);
    }
  }
  await page.screenshot({ path: info.outputPath('quests-home-mobile.png') });
  await opener.click();
  const dialog = page.locator('#m-quests-screen');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('progressbar')).toHaveCount(3);
  expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath('quests-sheet-mobile.png') });
  // The pointer rests where the opener was; a help button under it would open its tip, and Escape closes that first.
  await page.mouse.move(0, 0);
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
  await expect(opener).toBeFocused();
  await startBot(page);
  await page.click('#menubtn');
  await finishAnimations(page);
  await page.click('#p-quests');
  await expect(dialog).toBeVisible();
  await expect(page).toHaveURL(/#\/quests$/);
  await page.click('#quest-close');
  await expect(dialog).not.toBeVisible();
  await expect(page.locator('#p-quests')).toBeFocused();
  await expect(page.locator('#m-pause')).toHaveJSProperty('hidden', false);
  await expect(page.locator('#p-resume')).toBeVisible();
  await page.click('#p-quests');
  await expect(page).toHaveURL(/#\/quests$/);
  await page.click('#menubtn');
  await expect(dialog).toBeHidden();
  await expect(page.locator('#p-quests')).toBeFocused();
  await expect(page.locator('#p-resume')).toBeVisible();
  expect(await page.evaluate(async () => {
    return window.__wbDebug!.session().match.phase;
  })).toBe('paused');
});

test('Escape with the pointer on a help button closes the help first, then the sheet @mobile', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await boot(page);
  await page.locator('#m-quests').click();
  const dialog = page.locator('#m-quests-screen');
  await expect(dialog).toBeVisible();
  const help = dialog.locator('.helpbtn').first();
  await help.hover();
  const panel = dialog.locator('.helppanel').first();
  await expect(panel).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
});

/** One payable participation quest (D01, 5 gold) and a real bot match that finishes it; match gold is 30 at reward level 999. */
async function finishParticipationQuest(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const api = window.__wbDebug!, S = api.session(), quests = api.quests!, saveStats = api.saveStats!;
    const cataloguePath = '/src/profile/quest-catalogue.ts';
    const { questDefinition } = await import(cataloguePath);
    const st = S.stats[S.profile!.id];
    // One payable participation row; other rows require a second match or Turbo.
    const q = structuredClone(st.quests) as Record<'daily' | 'weekly', { quests: { id: string; slot: string }[] }>;
    q.daily.quests = q.daily.quests.map((old: {
      id: string;
      slot: string;
    }, i: number) => ({
      id: old.id, slot: old.slot, typeId: ['D01', 'D08', 'D09'][i], target: [1, 2, 2][i], gold: [5, 10, 15][i], progress: 0, distinct: [], params: {},
    }));
    q.weekly.quests = q.weekly.quests.map((old: {
      id: string;
      slot: string;
    }, i: number) => {
      // Full-week shape: catalogue gold and a catalogue target, so the save codec accepts the pair.
      const typeId = ['W03', 'W04', 'W02', 'W05', 'W06'][i], def = questDefinition(typeId);
      return { id: old.id, slot: old.slot, gold: def.gold, typeId, target: def.targets[0], progress: 0, distinct: [], params: {} };
    });
    st.quests = q;
    // This fixture isolates quest payouts: the one-time first-win bonus was already paid.
    st.firstWinGold = true;
    st.rewardLevel = 999;
    await saveStats(S.profile!.id, st);
    quests.replace();
    await quests.activate(S.profile!.id, false);
  });
  await startBot(page);
  await page.evaluate(async () => {
    const S = window.__wbDebug!.session();
    const m = S.match;
    m.phase = 'play';
    m.score = [14, 0];
    Object.assign(m.ball, { x: 760, y: 480, vx: 0, vy: 5, grounded: false });
    window.__tick(2);
  });
}

// #1408: a finished quest no longer pays at the match end. The gold waits for the claim button; Purist shows none, so it is lost at the reset.
test('quests pay their gold once at the claim @desktop @mobile', async ({ page }) => {
  await boot(page);
  await finishParticipationQuest(page);
  await expect.poll(async () => (await stored(page)).quests.daily.quests[0].progress).toBe(1);
  const finished = await stored(page);
  expect(finished.gold).toBe(30);
  expect(finished.quests.daily.quests[0].receipt).toBeUndefined();
  await page.evaluate(async () => {
    const api = window.__wbDebug!, S = api.session(), recordProfileGame = api.recordProfileGame!;
    recordProfileGame(0, S.match.stats);
  });
  await page.reload();
  await finishAnimations(page);
  expect((await stored(page)).gold).toBe(30);
  // The reload restores the match setup; its back buttons lead to the home menu.
  for (let step = 0; step < 3 && !(await page.locator('#m-quests').isVisible()); step++) {
    await page.getByRole('button', { name: /Back/ }).first().click();
    await finishAnimations(page);
  }
  await expect(page.locator('#m-quests')).toBeVisible();
  // The home badge counts the gold to claim before the open quests.
  await expect(page.locator('#m-quests-badge')).toHaveText('1');
  await expect(page.locator('#m-quests')).toHaveAccessibleName(/1 reward to claim/);
  await page.click('#m-quests');
  await finishAnimations(page);
  const row = page.locator('#m-quests-screen .quest-line').first();
  await expect(row).toHaveAttribute('data-quest-status', 'claimable');
  const claim = row.locator('button[data-quest-claim]');
  await expect(claim).toHaveAccessibleName(/Claim 5 gold/);
  await claim.click();
  await expect(row).toHaveAttribute('data-quest-status', 'credited');
  await expect(row.locator('button[data-quest-claim]')).toHaveCount(0);
  await expect.poll(async () => (await stored(page)).gold).toBe(35);
  const paid = await stored(page);
  expect(paid.goldEarned).toBe(35);
  expect(paid.quests.daily.quests[0].receipt).toBe(`quest:${paid.quests.daily.quests[0].id}`);
  // A second claim of the same quest pays nothing, also after a reload.
  // The menu navigation dropped the debug query from the address: load the debug URL again, as boot() does.
  await page.goto(`http://127.0.0.1:${modulePort}/?wbdebug=1`);
  await expectBooted(page);
  await finishAnimations(page);
  expect(await page.evaluate(async id => {
    const api = window.__wbDebug!, S = api.session(), quests = api.quests!;
    return quests.claim(S.profile!.id, id);
  }, paid.quests.daily.quests[0].id)).toBe(0);
  expect((await stored(page)).gold).toBe(35);
  // A quest finished in a period that has reset pays nothing: its day moves one back, so activation drops it with its period.
  const late = await page.evaluate(async () => {
    const api = window.__wbDebug!, S = api.session(), quests = api.quests!, saveStats = api.saveStats!;
    const st = S.stats[S.profile!.id], daily = (st.quests as { daily: { key: string; quests: { id: string; slot: string; target: number; progress: number; receipt?: string }[] } }).daily;
    const day = new Date(`${daily.key}T12:00:00Z`); day.setUTCDate(day.getUTCDate() - 1);
    const key = day.toISOString().slice(0, 10);
    daily.key = key;
    for (const q of daily.quests) { q.id = `${S.profile!.id}:daily:${key}:${q.slot}`; q.progress = q.target; delete q.receipt; }
    await saveStats(S.profile!.id, st);
    quests.replace();
    return quests.claim(S.profile!.id, daily.quests[1]!.id);
  });
  expect(late).toBe(0);
  expect((await stored(page)).gold).toBe(35);
});

test('quests finished in Purist show no claim button and pay no quest gold @desktop', async ({ page }) => {
  await boot(page, true);
  await expect(page.locator('#m-quests')).not.toBeVisible();
  await expect(page.locator('#m-quest-card')).toHaveCount(0);
  await finishParticipationQuest(page);
  await expect.poll(async () => (await stored(page)).quests.daily.quests[0].progress).toBe(1);
  const finished = await stored(page);
  expect(finished.quests.daily.quests[0].receipt).toBeUndefined();
  expect(finished.gold).toBe(30);
  expect(finished.goldEarned).toBe(30);
  await page.reload();
  await finishAnimations(page);
  expect((await stored(page)).gold).toBe(30);
  await expect(page.locator('#m-quests')).not.toBeVisible();
  await expect(page.locator('[data-quest-claim]')).toHaveCount(0);
});

test('quests compact desktop entry leaves menu controls usable @desktop', async ({ page }) => {
  await boot(page);
  for (const [width, height] of [[900, 600], [768, 1024]]) {
    await page.setViewportSize({ width, height });
    await expect.poll(() => page.evaluate(() => {
      window.__tick(2);
      return document.body.clientWidth === innerWidth;
    })).toBe(true);
    await finishAnimations(page);
    const opener = page.locator('#m-quests');
    await expect(opener).toBeVisible();
    await expectProfileQuestEntry(page);
    const b = (await opener.boundingBox())!;
    expect(b.x).toBeGreaterThanOrEqual(0);
    expect(b.y).toBeGreaterThanOrEqual(0);
    expect(b.x + b.width).toBeLessThanOrEqual(width);
    expect(b.y + b.height).toBeLessThanOrEqual(height);
    for (const selector of ['#settings-button', '#m-news-icon', '#m-replays1', '#m-playbig', '#m-profile1', '#m-inv1', '#m-ach1', '.home-quick button:not([hidden])']) {
      for (const part of await page.locator(selector).all()) {
        const other = (await part.boundingBox())!;
        expect(b.x + b.width <= other.x || other.x + other.width <= b.x || b.y + b.height <= other.y || other.y + other.height <= b.y, `${width}x${height}: quest summary clears ${selector}`).toBe(true);
      }
    }
    // Native hit testing at the measured point avoids WebKit's scroll animation waiting on the frozen rAF clock.
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
    await expect(page.locator('#m-quests-screen')).toBeVisible();
    const close = (await page.locator('#quest-close').boundingBox())!;
    await page.mouse.click(close.x + close.width / 2, close.y + close.height / 2);
    await expect(opener).toBeFocused();
  }
});


test('quests owns browser history and reloads safely @desktop @mobile', async ({ page }, info) => {
  await boot(page);
  const opener = page.locator('#m-quests');
  const before = await page.evaluate(() => history.length);
  if (info.project.use.hasTouch) await opener.tap(); else await opener.click();
  await expect(page).toHaveURL(/#\/quests$/);
  await expect(page.locator('#m-quests-screen')).toBeVisible();
  expect(await page.evaluate(() => history.length)).toBe(before + 1);
  await page.goBack(); // Native traversal, including the phone's Back gesture, delivers popstate.
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
  await expect(opener).toBeFocused();
  await page.goForward();
  await expect(page.locator('#m-quests-screen')).toBeVisible();
  await page.reload();
  await expect(page.locator('#m-quests-screen')).toBeVisible();
  await expect(page).toHaveURL(/#\/quests$/);
  await page.click('#quest-close');
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
  await expect(opener).toBeFocused();
  await opener.click();
  await expect(page.locator('#m-quests-screen')).toBeVisible();
  await page.mouse.move(0, 0);
  await page.keyboard.press('Escape');
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
  await expect(opener).toBeFocused();
});

test('quests browser Back and Forward retain the paused match @desktop @mobile', async ({ page }) => {
  await boot(page);
  await startBot(page);
  await page.click('#menubtn');
  await expect(page.locator('#m-pause')).toHaveJSProperty('hidden', false);
  const identity = await page.evaluate(() => history.state.wbNav.identity);
  await page.click('#p-quests');
  await expect(page).toHaveURL(/#\/quests$/);
  await page.goBack();
  await expect(page.locator('#m-pause')).toHaveJSProperty('hidden', false);
  await expect(page.locator('#p-quests')).toBeFocused();
  await expect(page.locator('#navigation-leave')).not.toBeVisible();
  await page.goForward();
  await expect(page.locator('#m-quests-screen')).toBeVisible();
  await expect(page.locator('#navigation-leave')).not.toBeVisible();
  expect(await page.evaluate(() => history.state.wbNav.identity)).toBe(identity);
  await page.reload();
  await expect(page.locator('#m-quests-screen')).toBeVisible();
  await page.click('#quest-close');
  // The old pause entry has no in-memory match after reload, but the started match is held (#2407): the home screen offers it.
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
  await expect(page.locator('#m-step1 [data-open-match]')).toBeVisible();
});

test('pad B closes quests and restores the opener @desktop', async ({ page }) => {
  await page.addInitScript(() => {
    const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
    const pad = { index: 0, mapping: 'standard', connected: true, axes: [0, 0], buttons };
    Object.assign(window, { questPad: pad });
    Object.defineProperty(navigator, 'getGamepads', { value: () => [pad] });
  });
  await boot(page);
  await page.click('#m-quests');
  await expect(page.locator('#m-quests-screen')).toBeVisible();
  await page.evaluate(() => {
    const pad = (window as unknown as { questPad: { buttons: { pressed: boolean; value: number }[] } }).questPad;
    pad.buttons[1] = { pressed: true, value: 1 };
    window.__tick(2);
    pad.buttons[1] = { pressed: false, value: 0 };
    window.__tick(2);
  });
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
  await expect(page.locator('#m-quests')).toBeFocused();
});

/** A quick search left running behind a bot match (Quests opened over its pause list), then the home screen: the pill shows the search is alive (#2307 AC-3). */
async function backgroundSearchHome(page: Page) {
  await seedPage(page, { preset: PRESETS.player });
  await page.routeWebSocket(/.*/, () => {});   // a held signalling socket: the search stays waiting
  await page.clock.install();
  await page.goto(`http://127.0.0.1:${modulePort}/?wbdebug=1`);
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false, { timeout: BOOT_TIMEOUT_MS });
  await openPlay(page);
  await page.click('#oc-quick');
  await page.clock.runFor(QUICK_ALTERNATIVES_MS + 500);
  await page.click('#os-bot');
  await expect(page.locator('#menu')).toHaveClass(/hidden/);
  await page.click('#menubtn');
  await expect(page.locator('#m-pause')).toHaveJSProperty('hidden', false);
  // Quests over the pause list: its step back is no departure either.
  await page.click('#p-quests');
  await expect(page.locator('#m-quests-screen')).toBeVisible();
  await page.goBack();
  await expect(page.locator('#m-pause')).toHaveJSProperty('hidden', false);
  await expect(page.locator('#online-quick-bar'), 'pause: search still running').toBeVisible();
  await page.click('#p-main');
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
  await expect(page.locator('#online-quick-bar')).toBeVisible();
}

test('leaving quests keeps a background quick search @desktop', async ({ page }) => {
  await backgroundSearchHome(page);
  const leaves: [string, () => Promise<unknown>][] = [
    ['Close', () => page.click('#quest-close')],
    ['Escape', async () => { await page.mouse.move(0, 0); await page.keyboard.press('Escape'); }],
    ['browser Back', () => page.goBack()],
  ];
  for (const [how, leave] of leaves) {
    await page.click('#m-quests');
    await expect(page.locator('#m-quests-screen')).toBeVisible();
    await expect(page.locator('#online-quick-bar'), `${how}: open`).toBeVisible();
    await leave();
    await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
    await expect(page.locator('#online-quick-bar'), `${how}: search still running`).toBeVisible();
  }
});

// #2725: the card starts below the logo block (the rule of Settings, base.css), so no end of the tagline shows beside its ribbon and no edge of the ball shows below it.
// At 2560x1440 the three-row daily card ends 39px above the bottom of the ball (210px before #2725), so the ball is checked up to 1920px.
for (const [width, height] of [[1280, 800], [1920, 1080], [2560, 1440]] as const) {
  test(`the quest card leaves the tagline whole and covers the ball up to 1920px: ${width}x${height} @desktop`, async ({ page }, info) => {
    await page.setViewportSize({ width, height });
    await boot(page);
    await finishAnimations(page);
    const { ball, transform } = (await homeLayout(page)).placement, v = transform!;
    const ballBottom = (ball.y + BALL_R0) * v.s + v.oy;
    await settleHome(page);
    await page.click('#m-quests');
    for (const tab of ['daily', 'weekly']) {
      await page.locator(`#m-quests-screen [data-tab="${tab}"]`).click();
      await finishAnimations(page);
      const at = await page.evaluate(() => {
        const box = (s: string) => document.querySelector(s)!.getBoundingClientRect();
        return { tagline: box('#m-main-tagline').bottom, ribbon: box('#cardwrap > .ptitle').top, card: box('#cardwrap').bottom };
      });
      await page.screenshot({ path: info.outputPath(`quests-${tab}.png`) });
      expect.soft(at.ribbon, `${tab}: the ribbon starts below the tagline`).toBeGreaterThanOrEqual(at.tagline);
      if (width <= 1920) expect.soft(at.card, `${tab}: the card ends below the ball`).toBeGreaterThanOrEqual(ballBottom);
      expect.soft(at.card, `${tab}: the card ends inside the window`).toBeLessThanOrEqual(height);
    }
  });
}
