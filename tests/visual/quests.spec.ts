import { expect, test, type Page } from '@playwright/test';
import { createServer, type ViteDevServer } from 'vite';
import { join } from 'node:path';
import { playwrightPorts } from '../support/playwright-ports';
import { PRESETS } from './presets';
import { finishAnimations } from './scenarios';

let modulePort: number;

let server: ViteDevServer;

test.beforeAll(async ({}, info) => {
  modulePort = playwrightPorts('visual', process.env, info.config.workers).workerPort(info.parallelIndex);
  server = await createServer({
    cacheDir: join(import.meta.dirname, '__out__', `quest-vite-${process.env.ROTA_DB_SUFFIX ?? 'w2'}-${info.parallelIndex}`),
    server: { host: '127.0.0.1', port: modulePort, strictPort: true, hmr: false },
    // The merge gate sets NODE_ENV=production; the fixture server still needs the test hook.
    define: { __WB_DEBUG_HOOK__: 'true' },
  });
  await server.listen();
});

test.afterAll(async () => {
  await server?.close();
});

async function boot(page: Page, purist = false) {
  await page.addInitScript(({ preset, purist }) => {
    if (localStorage.getItem('bv.profiles')) {
      return;
    }
    for (const [key, value] of Object.entries(preset)) {
      localStorage.setItem(key, value);
    }
    const settings = JSON.parse(localStorage.getItem('bv.settings')!);
    localStorage.setItem('bv.settings', JSON.stringify({ ...settings, purist, lang: 'en' }));
  }, { preset: PRESETS.player, purist });
  await page.addInitScript({ path: join(import.meta.dirname, 'determinism.js') });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`http://127.0.0.1:${modulePort}/?wbdebug=1`);
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
  await page.evaluate(() => window.__tick(2));
  await finishAnimations(page);
}

async function stored(page: Page) {
  return page.evaluate(() => JSON.parse(localStorage.getItem('bv.stats.prof0001') ?? '{}'));
}
/** Layout size, how much the nearest tilted or scaled ancestor (the home stack) widens a square, and the painted size. */
async function questEntrySize(opener: import('@playwright/test').Locator) {
  return opener.evaluate(el => {
    // The home stack is tilted and scaled to the viewport (a named stage in control-size.spec.ts): a 32px square paints a bounding box of 32 * (|a| + |b|).
    let spread = 1;
    for (let n = el.parentElement; n; n = n.parentElement) { const m = new DOMMatrix(getComputedStyle(n).transform === 'none' ? undefined : getComputedStyle(n).transform); if (Math.abs(m.a - 1) > 1e-3 || Math.abs(m.b) > 1e-3) { spread = Math.abs(m.a) + Math.abs(m.b); break; } }
    const r = el.getBoundingClientRect();
    return { layout: [(el as HTMLElement).offsetWidth, (el as HTMLElement).offsetHeight], stage: spread, painted: [r.width, r.height] };
  });
}

async function expectProfileQuestEntry(page: Page): Promise<void> {
  const opener = page.locator('#m-quests');
  await expect(opener).toBeVisible();
  const icon = (await opener.boundingBox())!;
  const profile = (await page.locator('#m-profile1').boundingBox())!;
  const state = (await stored(page)).quests;
  const count = [...state.daily.quests, ...state.weekly.quests]
    .filter((quest: { progress: number; target: number }) => quest.progress < quest.target).length;
  const badge = page.locator('#m-quests-badge');
  const badgeText = await badge.count() ? await badge.textContent() : null;
  console.log(`QUEST ENTRY ${JSON.stringify({ viewport: page.viewportSize(), icon, profile, open: count, badge: badgeText })}`);
  const size = await questEntrySize(opener);
  expect(size.layout).toEqual([32, 32]);
  // The home stack is scaled to the viewport (a named stage in control-size.spec.ts): the painted box is 32 times that scale.
  expect(size.painted[0]).toBeCloseTo(32 * size.stage, 1);
  expect(size.painted[1]).toBeCloseTo(32 * size.stage, 1);
  await expect(opener).toHaveAccessibleName(new RegExp(`quest.*${count}`, 'i'));
  await expect(badge).toHaveText(String(count));
  const gap = Math.max(profile.x - icon.x - icon.width, icon.x - profile.x - profile.width);
  expect(gap).toBeGreaterThanOrEqual(0);
  expect(gap).toBeLessThanOrEqual(24);
  const overlap = Math.min(icon.y + icon.height, profile.y + profile.height) - Math.max(icon.y, profile.y);
  expect(overlap).toBeGreaterThanOrEqual(Math.min(icon.height, profile.height) / 2);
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
  const card = page.locator('#m-quest-card');
  await expect(card).toBeVisible();
  await expect(card.locator('[data-quest-row]')).toHaveCount(3);
  await expect(card.getByRole('progressbar')).toHaveCount(3);
  await expectProfileQuestEntry(page);
  const menuUrl = page.url();
  await page.locator('#m-quests').click();
  await expect(page.locator('#cardwrap #m-quests-screen')).toBeVisible();
  await expect(page.locator('#m-title')).toHaveText('Quests');
  expect(page.url()).toBe(menuUrl);
  await page.locator('#m-quests-screen [data-tab="daily"]').focus();
  await page.keyboard.press('ArrowUp');   // the close X sits at the panel corner, above the tabs
  await expect(page.locator('#quest-close')).toBeFocused();
  await page.locator('#quest-close').click();
  await expect(page.locator('#m-quests')).toBeFocused();
  await expect(card).toBeVisible();
  await page.screenshot({ path: info.outputPath('quests-home-desktop.png') });
  const before = (await stored(page)).quests;
  expect(before.daily.quests).toHaveLength(3);
  expect(before.weekly.quests).toHaveLength(2);
  await card.locator('[data-tab="weekly"]').click();
  await expect(card.locator('[data-quest-row]')).toHaveCount(2);
  await page.reload();
  await finishAnimations(page);
  await expect(card).toBeVisible();
  expect((await stored(page)).quests).toEqual(before);
  await page.locator('#m-quests').click();
  await page.evaluate(() => { location.hash = '/play'; });
  await expect(page.locator('#m-sub')).toHaveJSProperty('hidden', false);
  await expect(page.locator('#m-title')).toHaveText('Wobble Beach');
  await page.goBack();
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
  await expect(page.locator('#m-title')).toHaveText('Wobble Beach');
});

test('quests mobile entry and pause sheet preserve focus and fit minimum phone @mobile', async ({ page }, info) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await boot(page);
  const opener = page.locator('#m-quests');
  await expect(opener).toBeVisible();
  await expect(opener).toHaveAccessibleName(/quest/i);
  await expectProfileQuestEntry(page);
  const b = (await opener.boundingBox())!;
  expect((await questEntrySize(opener)).layout).toEqual([32, 32]);
  expect(b.x).toBeGreaterThanOrEqual(0);
  expect(b.x + b.width).toBeLessThanOrEqual(320);
  for (const selector of ['#settings-button', '#m-news-icon', '#m-brand .logo .L', '#m-brand .logo-ball', '#m-playbig']) {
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
  const pauseUrl = page.url();
  await page.click('#quest-close');
  await expect(dialog).not.toBeVisible();
  await expect(page.locator('#p-quests')).toBeFocused();
  await expect(page.locator('#m-pause')).toHaveJSProperty('hidden', false);
  await expect(page.locator('#p-resume')).toBeVisible();
  await page.click('#p-quests');
  expect(page.url()).toBe(pauseUrl);
  await page.click('#menubtn');
  await expect(dialog).toBeHidden();
  await expect(page.locator('#p-quests')).toBeFocused();
  await expect(page.locator('#p-resume')).toBeVisible();
  expect(await page.evaluate(async () => {
    const path = '/src/app/host.ts';
    return (await import(path)).S.match.phase;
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

test('quests add fixed gold once through real settlement even in Purist @desktop @mobile', async ({ page }) => {
  await boot(page, true);
  await expect(page.locator('#m-quests')).not.toBeVisible();
  await expect(page.locator('#m-quest-card')).not.toBeVisible();
  await page.evaluate(async () => {
    const hostPath = '/src/app/host.ts';
    const questPath = '/src/app/quests.ts';
    const { S, repo } = await import(hostPath);
    const { quests } = await import(questPath);
    const cataloguePath = '/src/profile/quest-catalogue.ts';
    const { questDefinition } = await import(cataloguePath);
    const st = S.stats[S.profile.id];
    // One payable participation row; other rows require a second match or Turbo.
    const q = structuredClone(st.quests);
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
      const typeId = i === 0 ? 'W03' : 'W05', def = questDefinition(typeId);
      return { id: old.id, slot: old.slot, gold: def.gold, typeId, target: def.targets[0], progress: 0, distinct: [], params: {} };
    });
    st.quests = q;
    st.rewardLevel = 999;
    await repo.saveStats(S.profile.id, st);
    quests.replace();
    await quests.activate(S.profile.id, false);
  });
  await startBot(page);
  await page.evaluate(async () => {
    const path = '/src/app/host.ts';
    const { S } = await import(path);
    const m = S.match;
    m.phase = 'play';
    m.score = [14, 0];
    Object.assign(m.ball, { x: 760, y: 480, vx: 0, vy: 5, grounded: false });
    window.__tick(2);
  });
  await expect.poll(async () => (await stored(page)).gold).toBe(35);
  const paid = await stored(page);
  expect(paid.quests.daily.quests[0].progress).toBe(1);
  expect(paid.quests.daily.quests[0].receipt).toBe(`quest:${paid.quests.daily.quests[0].id}`);
  expect(paid.goldEarned).toBe(35);
  await page.evaluate(async () => {
    const hostPath = '/src/app/host.ts';
    const profilePath = '/src/app/profile-service.ts';
    const { S } = await import(hostPath);
    const { recordProfileGame } = await import(profilePath);
    recordProfileGame(0, S.match.stats);
  });
  expect((await stored(page)).gold).toBe(35);
  await page.reload();
  await finishAnimations(page);
  expect((await stored(page)).gold).toBe(35);
  await expect(page.locator('#m-quests')).not.toBeVisible();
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
    for (const selector of ['#settings-button', '#m-news-panel', '#m-playbig', '#m-profile1', '#m-step1 .sub button', '#m-wardrobe', '#m-brand .logo .L', '#m-brand .logo-ball']) {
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
