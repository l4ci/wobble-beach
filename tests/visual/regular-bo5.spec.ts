import { seedPage } from './boot-page';
import type { QuestState } from '../../src/config/quests';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { createServer, type ViteDevServer } from 'vite';
import { join } from 'node:path';
import { playwrightPorts } from '../support/playwright-ports';
import { BOOT_TIMEOUT_MS } from './wait-for-state';
import { PRESETS } from './presets';
import { finishAnimations } from './scenarios';
import { openPlay, pickSetupInput } from './menu-entry';
import { onboard } from '../support/onboarding';

async function fits(locator: Locator): Promise<void> {
  await locator.scrollIntoViewIfNeeded();
  const metrics = await locator.evaluate(el => {
    const r = el.getBoundingClientRect();
    // The content must stay inside the padding box. Not `scrollWidth`: on touch screens a chip's invisible hit-area extender
    // (#2014) overflows the chip and counts there.
    const range = document.createRange(); range.selectNodeContents(el);
    const z = Number.parseFloat(getComputedStyle(el.closest('#menu') ?? el).zoom) || 1;   // client sizes are the menu's lengths, rects window pixels (#2584)
    const text = range.getBoundingClientRect(), inner = { left: r.left + el.clientLeft * z, right: r.left + (el.clientLeft + el.clientWidth) * z };
    return { left: r.left, right: r.right, viewport: innerWidth, textFits: text.left >= inner.left - 0.5 && text.right <= inner.right + 0.5 };
  });
  expect(metrics.left).toBeGreaterThanOrEqual(0);
  expect(metrics.right).toBeLessThanOrEqual(metrics.viewport);
  expect(metrics.textFits).toBe(true);
}

for (const lang of ['de', 'en']) test(`regular selectors offer and preserve Bo5 (${lang}) @desktop @mobile`, async ({ page }, info) => {
  if (info.project.name.includes('mobile')) await page.setViewportSize({ width: 320, height: 568 });
  await seedPage(page, { preset: { 'bv.settings': JSON.stringify({ lang, muted: true, ballChoice: 2 }) }, missing: 'bv.settings' });
  await page.addInitScript(() => {
    const native = window.matchMedia.bind(window);
    window.matchMedia = query => {
      const result = native(query);
      if (query === '(any-hover:hover)') Object.defineProperty(result, 'matches', { value: true });
      return result;
    };
  });
  await page.goto('/dist/index.html');
  await onboard(page, 'Five sets');
  await openPlay(page); await page.click('.modebtn[data-mode="bot"]');
  for (const id of ['c-sets', 't-sets', 'ol-sets']) {
    if (id === 't-sets') { await page.click('#m-back'); await page.click('.modebtn[data-mode="tournament"]'); }
    if (id === 'ol-sets') { await page.click('#t-back'); await page.click('#oc-friend'); }
    const picker = page.locator(`#${id}`);
    if (id === 'ol-sets') {
      await expect(picker.getByRole('option', { includeHidden: true })).toHaveText([lang === 'de' ? '1 Satz' : '1 set', 'Best of 3', 'Best of 5']);
      await pickSetupInput(picker, /^Best of 5$/);
      await fits(picker.getByRole('combobox'));
      continue;
    }
    if (id === 't-sets') {
      const combo = picker.getByRole('combobox');
      await combo.evaluate(async el => { await Promise.all(el.closest('.cardwrap')!.getAnimations().map(a => a.finished.catch(() => {}))); });
      await fits(combo); await combo.click();
      await expect(picker.getByRole('option').locator('.dd-txt')).toHaveText([lang === 'de' ? '1 Satz' : '1 set', 'Best of 3', 'Best of 5']);
      for (const option of await picker.getByRole('option').all()) await fits(option);
      await picker.getByRole('option', { name: 'Best of 5', exact: true }).click();
      await expect(combo).toContainText('Best of 5');
    } else {
      console.log(`MEASURE ${id}: options=${await picker.locator('button').count()}`);
      await expect(picker.locator('button')).toHaveText([lang === 'de' ? '1 Satz' : '1 set', 'Best of 3', 'Best of 5']);
      for (const button of await picker.locator('button').all()) await fits(button);
      const bo5 = picker.getByRole('button', { name: 'Best of 5', exact: true });
      if (info.project.name.includes('mobile')) await bo5.tap(); else await bo5.click();
      await expect(picker.locator('.on')).toHaveText('Best of 5');
    }
    if (id !== 'ol-sets') await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('bv.settings')!).setsMode)).toBe(5);
  }
  // The regular and Custom drafts remain separate, including while toggling back.
  await page.locator('#ol-rules button').nth(1).click();
  await expect(page.locator('#ol-custom .row').nth(1).locator('.dd-val')).toHaveText(lang === 'de' ? '1 Satz' : '1 set');
  await page.locator('#ol-rules button').first().click();
  await expect(page.locator('#ol-sets .dd-val')).toHaveText('Best of 5');
  await page.reload();
  await expect(page.locator('#m-online')).toBeVisible();
  await expect(page).toHaveURL(/#\/play\/online$/);
  await page.click('#ol-back');
  await expect(page.locator('#m-sub')).toHaveJSProperty('hidden', false);
  await page.click('.modebtn[data-mode="bot"]');
  await expect(page.locator('#c-sets .on')).toHaveText('Best of 5');
});

// The dev server lets this test inspect the same live modules the app loaded; no production debug API is added.
let modulePort: number;
let moduleServer: ViteDevServer;
test.beforeAll(async ({}, info) => {
  modulePort = playwrightPorts('visual', process.env, info.config.workers).workerPort(info.parallelIndex);
  const cacheScope = process.env.ROTA_DB_SUFFIX ?? process.env.ROTA_SLOT ?? 'local';
  moduleServer = await createServer({
    cacheDir: join(import.meta.dirname, '__out__', `vite-${cacheScope}-${info.parallelIndex}`),
    server: { host: '127.0.0.1', port: modulePort, strictPort: true, hmr: false, watch: null },
    // The gate runs with NODE_ENV=production, so DEV is false here: the module server needs the test hook (#1046).
    define: { __WB_DEBUG_HOOK__: 'true' },
  });
  await moduleServer.listen();
});
test.afterAll(async () => { await moduleServer?.close(); });

type PaintedText = { text: string; left: number; right: number; top: number; bottom: number };
declare global { interface Window { __bo5Text: PaintedText[] } }

async function openLiveMatch(page: Page, lang: 'de' | 'en', format: 3 | 5): Promise<void> {
  await seedPage(page, { preset: PRESETS.player, clock: 'deterministic' }, ({ lang }) => {
    const settings = JSON.parse(localStorage.getItem('bv.settings')!);
    localStorage.setItem('bv.settings', JSON.stringify({ ...settings, lang }));
    window.__bo5Text = [];
    const fill = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function(text, x, y, maxWidth) {
      const m = this.measureText(text), tr = this.getTransform();
      const corners = [
        [x - m.actualBoundingBoxLeft, y - m.actualBoundingBoxAscent], [x + m.actualBoundingBoxRight, y - m.actualBoundingBoxAscent],
        [x - m.actualBoundingBoxLeft, y + m.actualBoundingBoxDescent], [x + m.actualBoundingBoxRight, y + m.actualBoundingBoxDescent],
      ].map(([px, py]) => new DOMPoint(px, py).matrixTransform(tr));
      window.__bo5Text.push({ text, left: Math.min(...corners.map(p => p.x)), right: Math.max(...corners.map(p => p.x)), top: Math.min(...corners.map(p => p.y)), bottom: Math.max(...corners.map(p => p.y)) });
      if (maxWidth === undefined) fill.call(this, text, x, y); else fill.call(this, text, x, y, maxWidth);
    };
  }, { lang });
  await page.goto(`http://127.0.0.1:${modulePort}/?wbdebug=1`);
  await expect.poll(() => page.evaluate(() => !!window.__wbDebug), { timeout: BOOT_TIMEOUT_MS }).toBe(true);
  await finishAnimations(page);
  await openPlay(page); await finishAnimations(page);
  await page.click('.modebtn[data-mode="bot"]'); await finishAnimations(page);
  await page.getByRole('button', { name: `Best of ${format}`, exact: true }).click();
  await page.evaluate(async () => {
    const colorsPath = '/src/profile/colors.ts', codecPath = '/src/storage/quest-codec.ts';
    const api = window.__wbDebug!, S = api.session(), quests = api.quests!, saveStats = api.saveStats!;
    const { ownedColors } = await import(colorsPath), { parseQuestState } = await import(codecPath);
    const st = S.stats[S.profile!.id], state = structuredClone(st.quests as QuestState);
    // Isolate ordinary match gold: these quests were already credited and their gold spent.
    // quests.spec.ts separately verifies the additive payout through this same match-end path.
    for (const q of [...state.daily.quests, ...state.weekly.quests]) {
      q.progress = q.target; q.receipt = `quest:${q.id}`;
      if (q.typeId === 'W01') q.distinct = Array.from({ length: q.target }, (_, i) => {
        const day = new Date(`${state.daily.key}T12:00:00Z`); day.setUTCDate(day.getUTCDate() + i); return day.toISOString().slice(0, 10);
      });
      if (q.typeId === 'W02') q.distinct = ownedColors(S.profile).slice(0, q.target);
      if (q.typeId === 'W03') q.distinct = ['0', '1', '2'].slice(0, q.target);
    }
    if (!parseQuestState(state)) throw new Error('Invalid prepaid quest fixture');
    // UI subscribers read during replace(), so install the fixture before invalidating their cache.
    st.quests = state; quests.replace();
    await saveStats(S.profile!.id, st); await quests.activate(S.profile!.id, false);
  });
  await page.click('#m-play');
  await page.evaluate(() => window.__tick(2));
  expect(await page.evaluate(async () => {
    const S = window.__wbDebug!.session();
    // These specs measure match gold only: level rewards (#943) are already paid, so a level-up adds none.
    S.stats[S.profile!.id].rewardLevel = 999;
    return { mode: S.mode, setsMode: S.setsMode, custom: S.custom.on };
  })).toEqual({ mode: 'bot', setsMode: format, custom: false });
}

async function winSet(page: Page, winner: 0 | 1, loserPoints = 0): Promise<{ phase: string; sets: number[]; rows: number; gold: number; games: number; wins: number; streak: number }> {
  return page.evaluate(async ({ winner, loserPoints }) => {
    const S = window.__wbDebug!.session();
    const m = S.match;
    // One deterministic ground contact enters the real frame/effect/profile path.
    m.phase = 'play'; m.score = winner === 0 ? [14, loserPoints] : [loserPoints, 14];
    Object.assign(m.ball, { x: winner === 0 ? 760 : 40, y: 480, vx: 0, vy: 5, grounded: false });
    window.__bo5Text = []; window.__tick(2);
    const st = S.stats[S.profile!.id];
    return { phase: m.phase, sets: [...m.sets], rows: m.setScores.length, gold: st.gold, games: st.games, wins: st.wins, streak: st.streak };
  }, { winner, loserPoints });
}

async function paintedFits(page: Page, expected: string): Promise<PaintedText> {
  const sample = await page.evaluate(expected => {
    window.__bo5Text = []; window.__tick(1);
    return window.__bo5Text.find(p => p.text === expected);
  }, expected);
  expect(sample, `painted ${expected}`).toBeDefined();
  const viewport = page.viewportSize()!;
  expect(sample!.left).toBeGreaterThanOrEqual(0);
  expect(sample!.right).toBeLessThanOrEqual(viewport.width);
  expect(sample!.top).toBeGreaterThanOrEqual(0);
  expect(sample!.bottom).toBeLessThanOrEqual(viewport.height);
  return sample!;
}

for (const lang of ['de', 'en'] as const) test(`five-set progression, announcements and real gold fit (${lang}) @desktop @mobile`, async ({ page }, info) => {
  if (info.project.use.hasTouch) await page.setViewportSize({ width: 320, height: 568 });
  await openLiveMatch(page, lang, 5);
  const states = [];
  for (const winner of [0, 0, 1, 1, 0] as const) {
    states.push(await winSet(page, winner));
    if (states.length < 5) {
      expect(states.at(-1)!.phase).toBe('setend');
      expect(states.at(-1)).toMatchObject({ gold: 0, games: 0, wins: 0, streak: 0 });
      await page.evaluate(() => window.__tick(30));
      const announcement = lang === 'de' ? `GEWINNT SATZ ${states.length}` : `WON SET ${states.length}`;
      await paintedFits(page, announcement);
      // #287 holds the announcement for four seconds after its entrance.
      await page.evaluate(() => window.__tick(200));
      expect((await page.evaluate(() => window.__wbDebug!.setBreak())).phase).toBe('setend');
      await paintedFits(page, announcement);
      await page.evaluate(() => window.__tick(40));
      expect(await page.evaluate(async () => {
        const S = window.__wbDebug!.session();
        return { phase: S.match.phase, score: [...S.match.score] };
      })).toEqual({ phase: 'serve', score: [0, 0] });
    }
  }
  expect(states.map(s => s.rows)).toEqual([1, 2, 3, 4, 5]);
  expect(states[3].sets).toEqual([2, 2]);
  expect(states[4]).toMatchObject({ phase: 'over', sets: [3, 2], rows: 5, gold: 170, games: 1, wins: 1, streak: 1 });
  // #286 replaced the "SATZ n · SÄTZE a : b" line with set diamonds; set-progress.spec.ts covers
  // the five-slot Bo5 layout (fifth-final). Here: the completed result paints no text set line.
  expect(await page.evaluate(() => { window.__bo5Text = []; window.__tick(1); return window.__bo5Text.some(p => /(?:SATZ|SET) [0-9] ·/.test(p.text)); })).toBe(false);
  await expect(page.locator('#gameover .award .gold')).toHaveText(lang === 'de' ? '+70 Gold' : '+70 gold');
  // The profile also receives the one-time +100 first-win bonus; match gold stays +70.
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('bv.stats.prof0001') ?? '{}').gold)).toBe(170);
  await expect(page.locator('#gameover .award .firstwingold')).toHaveText(lang === 'de' ? 'Erster Sieg: +100 Gold' : 'First win: +100 gold');
  await finishAnimations(page);
  await fits(page.locator('#gameover .award'));
  const card = await page.locator('#gameover .award').boundingBox(), buttons = await page.locator('#gameover .board-foot').boundingBox();
  expect(card!.y + card!.height + 8).toBeLessThanOrEqual(buttons!.y);
  console.log(`MEASURE ${lang} five sets: rows=${states[4].rows}, winner=${states[4].sets[0]}, match gold=70, first-win bonus=100, award/button gap=${buttons!.y - card!.y - card!.height}`);

  // A comparable Bo3 goes through the same app frame and persisted profile store.
  await page.click('#go-exit'); await finishAnimations(page);
  await page.click('#m-playbig'); await finishAnimations(page);
  await page.click('.modebtn[data-mode="bot"]'); await finishAnimations(page);
  await page.getByRole('button', { name: 'Best of 3', exact: true }).click(); await page.click('#m-play');
  const before = await page.evaluate(async () => { const S = window.__wbDebug!.session(); delete S.stats[S.profile!.id].rewardStreak; return S.stats[S.profile!.id].gold; });  // comparable base: no streak multiplier (#297)
  await winSet(page, 0); const bo3 = await winSet(page, 0);
  expect(bo3.gold - before).toBe(50);
  await expect(page.locator('#gameover .award .gold')).toHaveText(lang === 'de' ? '+50 Gold' : '+50 gold');
  console.log(`MEASURE ${lang} comparable Bo3: credited/displayed gold=${bo3.gold - before}; Bo5=70`);

  // Reuse the actual settled-online recording seam with the host's agreed regular rules.
  // Transport/handshake agreement is covered by the targeted handshake integration test.
  for (const format of [3, 5] as const) {
    const credited = await page.evaluate(async format => {
      const api = window.__wbDebug!, S = api.session(), recordProfileGame = api.recordProfileGame!;
      S.mode = 'online'; S.online.side = 0; S.online.phase = 'ended'; S.online.endReason = 'over';
      S.online.rules.setsMode = format; S.online.rules.custom.on = false;
      S.match.phase = 'over'; S.match.sets = [format === 3 ? 2 : 3, 0];
      S.match.setScores = Array.from({ length: S.match.sets[0] }, () => [15, 0]); S.match.score = [15, 0];
      delete S.stats[S.profile!.id].rewardStreak; S.matchIdentity++;   // base award only: no streak (#297), a new match
      const before = S.stats[S.profile!.id].gold;
      recordProfileGame(0, S.match.stats); window.__tick(2);
      return S.stats[S.profile!.id].gold - before;
    }, format);
    expect(credited).toBe(format === 3 ? 50 : 70);
    await expect(page.locator('#online-end')).toBeVisible();
    await expect(page.locator('#online-end .award .gold')).toHaveText(`+${credited} ${lang === 'de' ? 'Gold' : 'gold'}`);
    await finishAnimations(page);
    await fits(page.locator('#online-end .award'));
    const onlineCard = await page.locator('#online-end .award').boundingBox(), onlineButtons = await page.locator('#online-end .board-foot').boundingBox();   // the board's footer row (#1624)
    expect(onlineCard!.y + onlineCard!.height + 8).toBeLessThanOrEqual(onlineButtons!.y);
    expect(onlineButtons!.y + onlineButtons!.height).toBeLessThanOrEqual(page.viewportSize()!.height);
    console.log(`MEASURE ${lang} online Bo${format}: credited/displayed gold=${credited}, award/button gap=${onlineButtons!.y - onlineCard!.y - onlineCard!.height}`);
  }
});

for (const lang of ['de', 'en'] as const) test(`close loss credits and persists points gold (${lang}) @desktop @mobile`, async ({ page }, info) => {
  if (info.project.use.hasTouch) await page.setViewportSize({ width: 320, height: 568 });
  await openLiveMatch(page, lang, 3);
  await winSet(page, 1, 10);
  await page.evaluate(() => window.__tick(270));
  const loss = await winSet(page, 1, 10);
  console.log(`MEASURE ${lang} close Bo3 loss: credited gold=${loss.gold}`);
  expect(loss).toMatchObject({ phase: 'over', gold: 20, wins: 0, games: 1 });
  await expect(page.locator('#gameover .award .gold')).toHaveText(`+20 ${lang === 'de' ? 'Gold' : 'gold'}`);
  await expect(page.locator('#gameover .award .goldparts')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('bv.stats.prof0001') ?? '{}').gold)).toBe(20);
  await finishAnimations(page);
  await fits(page.locator('#gameover .award'));
  const onlineGold = await page.evaluate(async () => {
    const api = window.__wbDebug!, S = api.session(), recordProfileGame = api.recordProfileGame!;
    S.mode = 'online'; S.online.side = 0; S.online.phase = 'ended'; S.online.endReason = 'over';
    S.online.rules = { mode: 'online', setsMode: 3, turbo: false, custom: { ...S.custom, on: false } };
    S.matchIdentity++;
    const before = S.stats[S.profile!.id].gold;
    recordProfileGame(1, S.match.stats); window.__tick(2);
    return S.stats[S.profile!.id].gold - before;
  });
  expect(onlineGold).toBe(20);
  await expect(page.locator('#online-end .award .goldparts')).toHaveCount(0);
  await expect(page.locator('#online-end .award .gold')).toHaveText(`+20 ${lang === 'de' ? 'Gold' : 'gold'}`);
  await expect(page.locator('#online-end .award .streak')).toHaveCount(0);
  await finishAnimations(page);
  await fits(page.locator('#online-end .award'));
});
