import { seedPage } from './boot-page';
import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from './presets';
import { settleHome } from './menu-entry';
import { BOOT_TIMEOUT_MS, waitForRealFrames } from './wait-for-state';
import { collectPageErrors } from '../support/page-errors';

// #1725 T3: the career from the play-screen entry to a won match and the unlocked next opponent, and Purist (no entry,
// `/career` leads to the play screen, the start port refuses).

const entry = (page: Page) => page.locator('#m-sub #mode-career[data-mode="career"]');
const court = (page: Page) => page.evaluate(() => {
  const { arena, daytime } = window.__wbDebug!.session();
  return [arena, daytime];
});
const phase = (page: Page) => page.evaluate(() => window.__wbDebug!.session().match.phase);

async function boot(page: Page, purist = false, hash = '#/play'): Promise<void> {
  await seedPage(page, { preset: PRESETS.player, once: { storage: 'session', key: 'career-seeded' } }, ({ purist }) => {
    if (purist) localStorage.setItem('bv.settings', JSON.stringify({ ...JSON.parse(localStorage.getItem('bv.settings')!), purist: true }));
  }, { purist });
  await page.goto(`/dist/en/index.html?wbdebug=1${hash}`);
  await expect.poll(() => page.evaluate(() => !!window.__wbDebug), { timeout: BOOT_TIMEOUT_MS }).toBe(true);
}

/** Wins the running match: the player's side holds 14 points and the ball lands on the bot's side until the result shows. */
async function winMatch(page: Page): Promise<void> {
  await expect.poll(() => phase(page), { timeout: 15_000 }).toBe('play');
  await expect.poll(async () => {
    await page.evaluate(() => {
      const m = window.__wbDebug!.session().match;
      if (m.phase !== 'play') return;
      m.score = [14, 0];
      Object.assign(m.ball, { x: 760, y: 480, vx: 0, vy: 5, grounded: false });
    });
    return page.locator('#gameover').evaluate(e => (e as HTMLElement).hidden);
  }, { timeout: 30_000, intervals: [200] }).toBe(false);
}

test('the play-screen entry opens the career; a won match unlocks the next opponent @desktop @mobile', async ({ page }) => {
  const errors = collectPageErrors(page);
  await boot(page);
  await expect(entry(page), 'career entry not found').toBeVisible({ timeout: BOOT_TIMEOUT_MS });
  await expect(entry(page)).toHaveAccessibleName('Career, Next: Sunny');
  await expect(entry(page).locator('.mode-sub')).toHaveText('Sunny');
  await entry(page).click();
  await expect(page).toHaveURL(/#\/career$/);
  await expect(page.locator('#m-career')).toHaveJSProperty('hidden', false);
  await expect(page.locator('#m-career .career-opp[data-state="next"]')).toHaveAttribute('data-opponent', 'sunny');
  await expect(page.locator('#m-career .career-opp[data-boss]')).toHaveCount(4);

  await page.locator('#m-career .career-opp[data-state="next"] button[data-career]').click();
  await expect(page).toHaveURL(/#\/match\/bot$/);
  expect(await page.evaluate(() => (v => v?.kind === 'career' ? v.opponent : null)(window.__wbDebug!.session().matchVariant))).toBe('sunny');
  expect(await court(page)).toEqual(['beach', 'noon']);
  await winMatch(page);
  await expect(page.locator('#gameover .award .careergold')).toHaveText('First win over Sunny: +40 gold');
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('bv.stats.prof0001') ?? '{}').careerStep)).toBe(1);

  // Back on the play screen the entry names the unlocked opponent, and the career shows Sunny beaten.
  await page.goto('/dist/en/index.html?wbdebug=1#/play');
  await expect(entry(page)).toHaveAccessibleName('Career, Next: Chef Remy', { timeout: BOOT_TIMEOUT_MS });
  await entry(page).click();
  await expect(page.locator('#m-career .career-opp[data-opponent="sunny"]')).toHaveAttribute('data-state', 'beaten');
  await expect(page.locator('#m-career .career-opp[data-state="next"]')).toHaveAttribute('data-opponent', 'remy');
  expect(errors).toEqual([]);
});

test('after a career match the home quick-play row offers Career; it opens the career screen, whose Play starts the next opponent and whose Close returns home (#1839, #2408) @desktop @mobile', async ({ page }) => {
  const errors = collectPageErrors(page);
  await boot(page, false, '#/career');
  await page.locator('#m-career .career-opp[data-state="next"] button[data-career="sunny"]').click({ timeout: BOOT_TIMEOUT_MS });
  expect(await court(page)).toEqual(['beach', 'noon']);
  await winMatch(page);
  const counts = () => page.evaluate(() => JSON.parse(localStorage.getItem('bv.settings')!) as { playCounts: Record<string, number>; lastPlayedMode: string });
  await expect.poll(async () => (await counts()).playCounts.career).toBe(1);
  expect(await counts()).toMatchObject({ lastPlayedMode: 'career', playCounts: { bot: 0 } });

  await page.goto('/dist/en/index.html?wbdebug=1');
  const quick = page.locator('#m-step1 .home-quick [data-quick]');
  await expect(quick.first(), 'last played place').toHaveAttribute('data-quick', 'career', { timeout: BOOT_TIMEOUT_MS });
  await expect(quick.first()).toHaveText('Career');
  // A keyboard press opens the ladder on the next opponent with its Play in focus; no match starts.
  await quick.first().focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#\/career$/);
  await expect(page.locator('#m-career')).toHaveJSProperty('hidden', false);
  const next = page.locator('#m-career .career-opp[data-state="next"]');
  await expect(next).toHaveAttribute('data-opponent', 'remy');
  await expect(next).toBeInViewport();
  await expect(next.locator('button[data-career="remy"]')).toBeFocused();
  expect(await page.evaluate(() => window.__wbDebug!.session().matchVariant)).toBeNull();
  // Close returns to the home screen, not to the play screen.
  await page.locator('#career-back').click();
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false);
  await expect(page.locator('#m-sub')).toHaveJSProperty('hidden', true);
  // Opened again, its Play starts the next opponent as before.
  await quick.first().click();
  await next.locator('button[data-career="remy"]').click();
  await expect(page).toHaveURL(/#\/match\/bot$/);
  expect(await page.evaluate(() => (v => v?.kind === 'career' ? v.opponent : null)(window.__wbDebug!.session().matchVariant))).toBe('remy');
  expect(await court(page)).toEqual(['city', 'afternoon']);
  expect(errors).toEqual([]);
});

for (const zoom of [1, 0.6]) test(`Career quick play keeps the normal camera at stored zoom ${zoom} from its first frame and after resize (#1887) @desktop @mobile`, async ({ page }) => {
  await seedPage(page, { preset: PRESETS.player, clock: 'deterministic' }, ({ preset, zoom }) => {
    localStorage.setItem('bv.settings', JSON.stringify({ ...JSON.parse(preset['bv.settings']), viewZoom: zoom, lastPlayedMode: 'career', playCounts: { career: 1 } }));
    sessionStorage.setItem('career-seeded', '1');
  }, { preset: PRESETS.player, zoom });
  await boot(page, false, '#/career');
  const camera = () => page.evaluate(() => {
    const debug = window.__wbDebug!;
    debug.paintScene();
    return { camera: debug.session().camera.cur, view: debug.sceneView() };
  });
  await page.locator('[data-career="sunny"]').click();
  await page.evaluate(() => window.__tick(1));
  const normal = await camera();
  expect(normal.camera).toEqual({ x: 400, y: 300, zoom: 1, ax: 0.5, ay: 0.5 });

  // A new load keeps the started match open (#2407; leaving pauses it and stores it again); this spec starts another one, so the next document begins without it.
  await page.addInitScript(() => localStorage.removeItem('bv.openMatch.v1'));
  await page.goto('/dist/en/index.html?wbdebug=1');
  await expect.poll(() => page.evaluate(() => !!window.__wbDebug), { timeout: BOOT_TIMEOUT_MS }).toBe(true);
  await expect(page.locator('#m-step1')).toHaveJSProperty('hidden', false, { timeout: BOOT_TIMEOUT_MS });
  await page.evaluate(() => window.__tick(30));
  expect((await camera()).camera).not.toEqual(normal.camera);
  await settleHome(page);
  await page.locator('#m-step1 [data-quick="career"]').click();
  // The quick play button opens the career screen (#2408); its Play starts the match.
  await page.locator('#m-career [data-career="sunny"]').click();
  await page.evaluate(() => window.__tick(1));
  expect(await camera(), 'first frame matches the career-screen start').toEqual(normal);

  // Closing the menu and resizing deliver layout callbacks after newGame's camera reset.
  const viewport = page.viewportSize()!;
  await page.setViewportSize({ width: viewport.width + 20, height: viewport.height });
  await waitForRealFrames(page, 2);
  await page.evaluate(() => window.__tick(1));
  expect((await camera()).camera, 'layout callbacks keep the match camera').toEqual(normal.camera);
});

for (const [history, mode] of [[false, 'bot'], [false, 'online'], [true, 'bots'], [true, 'bot']] as const) {
  test(`home ${history ? 'last/most played' : 'default'} ${mode} quick play ${mode === 'online' ? 'keeps the home camera' : 'starts with the normal camera'} (#1887) @desktop @mobile`, async ({ page }) => {
    await seedPage(page, { preset: PRESETS.player }, ({ preset, history }) => {
      if (history) localStorage.setItem('bv.settings', JSON.stringify({ ...JSON.parse(preset['bv.settings']), lastPlayedMode: 'bots', playCounts: { bots: 1, bot: 3 } }));
      sessionStorage.setItem('career-seeded', '1');
    }, { preset: PRESETS.player, history });
    await boot(page, false, '');
    await settleHome(page);
    const home = await page.evaluate(() => structuredClone(window.__wbDebug!.session().camera.to));   // the boot tween may still run
    await page.locator(`#m-step1 [data-quick="${mode}"]`).click();
    if (mode === 'online') await expect(page.locator('#m-sub')).toHaveJSProperty('hidden', false);
    else {
      await expect(page.locator('#m-step2')).toHaveJSProperty('hidden', false);
      await page.locator('#m-play').click();
      await expect(page.locator('#menu')).toHaveClass(/\bhidden\b/);
    }
    // Online opens Play, which keeps the home beach behind its tiles (#2800); a started match has the normal camera.
    const expected = mode === 'online' ? home : { x: 400, y: 300, zoom: 1, ax: 0.5, ay: 0.5 };
    await expect.poll(() => page.evaluate(() => window.__wbDebug!.session().camera.cur)).toEqual(expected);
  });
}

// #1818: Career is a mode card of its own in the Allein row, the size of the vs Bot card; no pill above the row. Its look,
// title and next opponent, and every Allein name, stay whole inside their tiles: in the longest locales (Spanish and Polish
// "Bot contra bot", "Przeciw botowi") and at a 130 % root font size, which stands in for the browser text size (#1801).
for (const [width, height] of [[1280, 800], [390, 844], [844, 390]] as const) for (const lang of ['en', 'de', 'es', 'pl'] as const) for (const root of ['100%', '130%']) {
  test(`career card at ${width}x${height} (${lang}, ${root} text): own tile, as big as vs Bot, content whole @desktop`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    if (root !== '100%') await page.addInitScript(size => {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(`html{font-size:${size}}`);
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    }, root);
    await seedPage(page, { preset: PRESETS.player });
    await page.goto(`/dist/${lang}/index.html?wbdebug=1#/play`);
    await expect(entry(page)).toBeVisible({ timeout: BOOT_TIMEOUT_MS });
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all(document.getAnimations().map(a => a.finished.catch(() => {})));
    });
    const facts = await page.evaluate(() => {
      const card = document.getElementById('mode-career')!, bot = document.querySelector<HTMLElement>('#mg-solo .modebtn[data-mode="bot"]')!;
      const c = card.getBoundingClientRect(), b = bot.getBoundingClientRect();
      const parts = [...card.querySelectorAll<HTMLElement>('canvas, .mode-name, .mode-sub')];
      const inside = parts.every(p => { const r = p.getBoundingClientRect(); return r.width > 0 && r.left >= c.left - 0.5 && r.right <= c.right + 0.5 && r.top >= c.top - 0.5 && r.bottom <= c.bottom + 0.5; });
      const nameWhole = [...document.querySelectorAll<HTMLElement>('#mg-solo .mode-name')].every(n => {
        const tile = n.closest('button')!.getBoundingClientRect(), r = n.getBoundingClientRect();
        return n.scrollWidth <= n.clientWidth + 1 && n.scrollHeight <= n.clientHeight + 1 && r.top >= tile.top - 0.5 && r.bottom <= tile.bottom + 0.5;
      });
      const sub = card.querySelector<HTMLElement>('.mode-sub')!;
      return {
        subWhole: sub.textContent !== '' && sub.scrollHeight <= sub.clientHeight + 1,
        inRow: card.parentElement === bot.parentElement && card.matches('.tiles > #mode-run + .mode-career'),
        sameSize: Math.abs(c.width - b.width) <= 1 && Math.abs(c.height - b.height) <= 1, sameRow: Math.abs(c.top - b.top) <= 1 || (innerWidth < 640 && Math.abs(c.left - b.left) <= 1),   // on a phone the four Solo tiles stand two by two (#2976)
        parts: parts.map(p => p.tagName === 'CANVAS' ? 'look' : p.classList.contains('mode-name') ? 'title' : 'next'),
        inside, nameWhole, pill: !!document.querySelector('#mg-solo > #mode-career'),
      };
    });
    expect(facts).toEqual({ subWhole: true, inRow: true, sameSize: true, sameRow: true, parts: ['look', 'title', 'next'], inside: true, nameWhole: true, pill: false });
  });
}

// #1818 AC-4: the keyboard reaches the card, opens the career with Enter, and Back returns the focus to it.
test('browser Back and Forward to the career show the next opponent again (#2821) @desktop', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await boot(page);
  await expect.poll(() => page.evaluate(() => !!window.__wbDebug!.session().profile)).toBe(true);
  await page.evaluate(() => { const S = window.__wbDebug!.session(); S.stats[S.profile!.id]!.careerStep = 7; });
  await entry(page).click();
  const next = page.locator('#m-career .career-opp[data-state="next"]'), list = page.locator('#m-career');
  await expect(next).toBeInViewport({ ratio: 1 });
  await list.evaluate(e => { e.scrollTop = 0; });
  await expect(next).not.toBeInViewport();
  await page.goBack();
  await expect(page.locator('#m-sub')).toBeVisible();
  await page.goForward();
  await expect(next).toBeInViewport({ ratio: 1 });
});

test('the career card takes the focus back after the career @desktop', async ({ page }) => {
  await boot(page);
  await expect(entry(page)).toBeVisible({ timeout: BOOT_TIMEOUT_MS });
  await entry(page).focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#\/career$/);
  await expect(page.locator('#m-career')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#m-sub')).toBeVisible();
  await expect(entry(page)).toBeFocused();
});

test.describe('Purist', () => {
  test('the play screen has no career entry @desktop @mobile', async ({ page }) => {
    await boot(page, true);
    await expect(page.locator('#m-sub')).toHaveJSProperty('hidden', false, { timeout: BOOT_TIMEOUT_MS });
    await expect(page.locator('#mg-solo .modebtn[data-mode="bot"]')).toBeVisible();
    await expect(entry(page)).toBeHidden();
  });

  test('the route /career leads to the play screen @desktop @mobile', async ({ page }) => {
    await boot(page, true, '#/career');
    await expect(page.locator('#m-sub')).toHaveJSProperty('hidden', false, { timeout: BOOT_TIMEOUT_MS });
    await expect(page.locator('#m-career')).toHaveJSProperty('hidden', true);
    await expect(page).toHaveURL(/#\/play$/);
  });

  test('the career start port refuses: a Play click starts no match @desktop @mobile', async ({ page }) => {
    // The screen is never shown in Purist. Open it first, then switch Purist on underneath it: its Play button still
    // reaches the start port, which must refuse, so no path starts a career match.
    await boot(page, false, '#/career');
    const play = page.locator('#m-career .career-opp[data-state="next"] button[data-career="sunny"]');
    await expect(play).toBeVisible({ timeout: BOOT_TIMEOUT_MS });
    const state = () => page.evaluate(() => {
      const S = window.__wbDebug!.session();
      const v = S.matchVariant;
      return { career: v?.kind === 'career' ? v.opponent : null, identity: S.matchIdentity, menu: !document.getElementById('menu')!.classList.contains('hidden') };
    });
    await page.evaluate(() => { window.__wbDebug!.session().purist = true; });
    const before = await state();
    expect(before.career).toBeNull();
    await play.dispatchEvent('click');
    await page.waitForTimeout(500);
    expect(await state()).toEqual(before);
    await expect(page).not.toHaveURL(/#\/match\//);
  });
});
