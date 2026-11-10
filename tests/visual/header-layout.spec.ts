import { basename, join } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { PRESETS } from './presets';
import { finishAnimations } from './scenarios';
import { waitForBuildBoot } from './wait-for-state';

async function boot(page: Page) {
  await page.route(/^https:\/\/fonts\.googleapis\.com\/css2/, route => route.fulfill({
    path: 'tests/visual/fonts/fonts.css', contentType: 'text/css', headers: { 'access-control-allow-origin': '*' },
  }));
  await page.route('**/__fonts__/*', route => route.fulfill({
    path: join('tests/visual/fonts', basename(new URL(route.request().url()).pathname)), contentType: 'font/woff2',
  }));
  await page.addInitScript(preset => { (window as unknown as { __preset: object }).__preset = preset; }, PRESETS.player);
  await page.addInitScript({ path: 'tests/visual/determinism.js' });
  await page.goto('/dist/index.html?wbdebug=1');
  await waitForBuildBoot(page, test.info().timeout);
  await page.evaluate(() => window.__tick(1));
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => {
    const mm = window.matchMedia.bind(window);
    window.matchMedia = q => q === '(any-hover:hover)' ? { ...mm(q), matches: true } as MediaQueryList : mm(q);
  });
}

async function settle(page: Page) {
  // The visible-viewport host updates on the next native resize event and harness tick.
  await expect.poll(() => page.evaluate(() => {
    window.__tick(1);
    const body = document.body.getBoundingClientRect();
    return Math.abs(body.width - innerWidth) < 1 && Math.abs(body.height - innerHeight) < 1;
  })).toBe(true);
  await finishAnimations(page);
  await page.evaluate(() => document.fonts.ready);
}

const screens = [
  { mode: '', root: '#m-sub', title: '.mode-heading', content: '.cards', first: '.group', last: '.modebtn[data-mode="online"]' },
  { mode: 'online', root: '#m-online', title: '.screentitle', content: '.olwrap', first: '.olcard', last: '#ol-join' },
  { mode: 'status', root: '#m-online-status', title: '.screentitle', content: '.olwrap', first: '.olcard', last: '.olcard' },
  { mode: 'bot', root: '#m-step2', title: '.vs', content: '.setup', first: '#r-rules', last: '#c-diff' },
  { mode: '2p', root: '#m-step2', title: '.vs', content: '.setup', first: '#r-rules', last: '#m-slots .slot:last-child' },
  { mode: 'tournament', root: '#m-tour', title: '.vs', content: '.setup', first: '.row', last: '#t-players .slot:last-child' },
];

for (const mode of ['bot', '2p', 'tournament']) {
  test(`short landscape setup: ${mode} controls remain visible and operable @desktop @mobile`, async ({ page }, info) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await boot(page);
    await page.click('#m-playbig');
    await page.click(`.modebtn[data-mode="${mode}"]`);
    const root = page.locator(mode === 'tournament' ? '#m-tour' : '#m-step2');
    // Both pre-fix and fixed layouts are measured against their actual scrolling element.
    const scroller = async () => root.evaluate(el => {
      const flow = el.querySelector<HTMLElement>('.setup-flow');
      const area = flow && getComputedStyle(flow).display !== 'contents' ? flow : el.querySelector<HTMLElement>('.setup')!;
      return { height: area.clientHeight, scrollHeight: area.scrollHeight };
    });
    async function revealAndCheck(target: Locator) {
      await target.evaluate(el => {
        const root = el.closest('#m-step2,#m-tour')!;
        const flow = root.querySelector<HTMLElement>('.setup-flow');
        const area = flow && getComputedStyle(flow).display !== 'contents' ? flow : root.querySelector<HTMLElement>('.setup')!;
        const bounds = area.getBoundingClientRect(), control = el.getBoundingClientRect();
        area.scrollTop += control.top - bounds.top - (bounds.height - control.height) / 2;
      });
      await expect.poll(() => target.evaluate(el => {
        window.__tick(1);
        const root = el.closest('#m-step2,#m-tour')!;
        const flow = root.querySelector<HTMLElement>('.setup-flow');
        const area = flow && getComputedStyle(flow).display !== 'contents' ? flow : root.querySelector<HTMLElement>('.setup')!;
        const bounds = area.getBoundingClientRect(), control = el.getBoundingClientRect();
        const back = root.querySelector('.back')!.getBoundingClientRect();
        const settings = document.querySelector('#settings-button')!.getBoundingClientRect();
        const hit = document.elementFromPoint(control.left + control.width / 2, control.top + control.height / 2);
        return control.top >= Math.max(bounds.top, back.bottom, settings.bottom) && control.bottom <= Math.min(bounds.bottom, innerHeight)
          && control.height >= 24 && (hit === el || el.contains(hit));
      })).toBe(true);
    }
    for (const height of [240, 390]) {
      await page.setViewportSize({ width: 844, height });
      await settle(page);
      const geometry = await scroller();
      console.log(`SHORT-SETUP ${info.project.name} ${mode} 844x${height} ${JSON.stringify(geometry)}`);
      expect(geometry.height).toBeGreaterThanOrEqual(120);
      expect(geometry.scrollHeight).toBeGreaterThan(geometry.height);
      const sets = root.locator(mode === 'tournament' ? '#t-sets' : '#c-sets');
      const optionText = await sets.locator('button:not(.on)').last().innerText();
      const option = sets.getByRole('button', { name: optionText, exact: true });
      await revealAndCheck(option);
      await option.click();
      await expect(option).toHaveClass(/\bon\b/);
      const last = root.locator('.setup button:visible:enabled:not([aria-disabled="true"])').last();
      const players = await root.locator('#t-players > .slot:not(.add)').count();
      await revealAndCheck(last);
      // A native click must reach the final control. Sensor choices can legitimately
      // retain their state when permission is denied or automatic fallback applies.
      await last.evaluate(el => {
        document.documentElement.dataset.shortSetupClick = 'pending';
        el.addEventListener('click', () => { document.documentElement.dataset.shortSetupClick = 'received'; }, { capture: true, once: true });
      });
      await last.click();
      await expect(page.locator('html')).toHaveAttribute('data-short-setup-click', 'received');
      if (mode === 'tournament') await expect(root.locator('#t-players > .slot:not(.add)')).toHaveCount(players + 1);
      // The bottom action is in the same reachable scroll surface, clear of the toolbar.
      await revealAndCheck(root.locator(':scope .go').last());
    }
  });
}

test('header flow: visible content follows the complete title at every height @desktop @mobile', async ({ page }, info) => {
  await boot(page);
  const measurements: object[] = [];
  for (const screen of screens) {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/dist/index.html?wbdebug=1');
    await waitForBuildBoot(page, test.info().timeout);
    await page.evaluate(() => window.__tick(1));
    await page.click('#m-playbig');
    if (screen.mode) await page.click(`.modebtn[data-mode="${screen.mode === 'status' ? 'online' : screen.mode}"]`);
    if (screen.mode === 'status') await page.click('#ol-quick');
    for (const width of [1280, 844, 390]) {
      const gaps: number[] = [];
      for (const height of [480, 520, 600, 800, 1100, 1200]) {
        await page.setViewportSize({ width, height });
        await settle(page);
        const geometry = await page.locator(screen.root).evaluate((root, s) => {
          const title = root.querySelector(s.title)!.getBoundingClientRect();
          const content = root.querySelector<HTMLElement>(s.content)!;
          content.scrollTop = 0;
          const first = root.querySelector(s.first)!.getBoundingClientRect();
          const back = root.querySelector('.back')!.getBoundingClientRect();
          const settings = document.querySelector('#settings-button')!.getBoundingClientRect();
          const walker = document.createTreeWalker(root.querySelector(s.title)!, NodeFilter.SHOW_TEXT);
          const ink: DOMRect[] = [];
          while (walker.nextNode()) {
            if (!walker.currentNode.textContent?.trim()) continue;
            const range = document.createRange(); range.selectNodeContents(walker.currentNode);
            ink.push(...range.getClientRects());
          }
          return { gap: first.top - title.bottom, contentTop: content.getBoundingClientRect().top, titleTop: Math.min(...ink.map(r => r.top)),
            controlsBottom: Math.max(back.bottom, settings.bottom), settingsRight: settings.right, width: innerWidth };
        }, screen);
        gaps.push(geometry.gap);
        if (!process.env.MEASURE_HEADERS) {
          expect(geometry.gap, `${screen.mode || 'modes'} ${width}x${height}`).toBeGreaterThanOrEqual(4);
          expect(geometry.gap, `${screen.mode || 'modes'} ${width}x${height}`).toBeLessThanOrEqual(36);
          expect(geometry.titleTop).toBeGreaterThanOrEqual(geometry.controlsBottom + 4);
          expect(geometry.width - geometry.settingsRight).toBeLessThanOrEqual(24);
          const last = page.locator(screen.root).locator(screen.last);
          await page.locator(screen.root).locator(screen.content).evaluate(el => { el.scrollTop = el.scrollHeight; });
          const bounds = await last.boundingBox();
          const scroll = await page.locator(screen.root).locator(screen.content).boundingBox();
          expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(scroll!.y + scroll!.height + 1);
        }
      }
      measurements.push({ screen: screen.mode || 'modes', width, minGap: Math.min(...gaps), maxGap: Math.max(...gaps) });
      if (!process.env.MEASURE_HEADERS) expect(Math.max(...gaps) - Math.min(...gaps)).toBeLessThan(1);
    }
  }
  console.log(`HEADER-MEASUREMENTS ${info.project.name} ${JSON.stringify(measurements)}`);
});

test('match titles: desktop shares a size and fits long names without changing compact type @desktop @mobile', async ({ page }, info) => {
  await boot(page);
  await page.click('#m-playbig');
  await page.click('.modebtn[data-mode="bot"]');
  const measurements: object[] = [];
  for (const locale of ['de', 'en']) {
    for (const [width, height] of [[1280, 800], [1024, 768], [844, 390], [390, 844]]) {
      await page.setViewportSize({ width, height });
      await settle(page);
      const sizes: number[] = [];
      const gaps: number[] = [];
      const fits: boolean[] = [];
      for (const bot of [true, false]) {
        const geometry = await page.locator('#m-vs').evaluate((el, args) => {
          el.classList.toggle('bot-vs', args.bot);
          el.innerHTML = `<i>${'BeachVolleyPlayerX'}</i> vs <em>${args.bot ? '🤖 ' : ''}${'BeachVolleyPlayerX'}${args.bot ? ` (${args.locale === 'de' ? 'Schwer' : 'Medium'})` : ''}</em><small>Match setup</small>`;
          const title = el.getBoundingClientRect();
          const names = [...el.querySelectorAll('i,em')].map(name => { const r = document.createRange(); r.selectNodeContents(name); return r.getBoundingClientRect(); });
          return { size: parseFloat(getComputedStyle(el).fontSize), gap: document.querySelector('#m-step2 .setup')!.getBoundingClientRect().top - title.bottom,
            left: Math.min(...names.map(r => r.left)), right: Math.max(...names.map(r => r.right)),
            height: el.clientHeight, singleLineHeight: parseFloat(getComputedStyle(el).lineHeight) + el.querySelector<HTMLElement>('small')!.offsetHeight + 6 };
        }, { bot, locale });
        sizes.push(geometry.size); gaps.push(geometry.gap);
        fits.push(geometry.height <= geometry.singleLineHeight + 1 && geometry.left >= 0 && geometry.right <= width);
        if (!process.env.MEASURE_HEADERS && width > 700 && height > 600) {
          expect(geometry.size).toBeGreaterThan(26);
          expect(geometry.size).toBeLessThan(86);
          expect(geometry.height).toBeLessThanOrEqual(geometry.singleLineHeight + 1);
          expect(geometry.left).toBeGreaterThanOrEqual(0);
          expect(geometry.right).toBeLessThanOrEqual(width);
        }
      }
      measurements.push({ locale, width, height, sizes, gaps, fits });
      if (!process.env.MEASURE_HEADERS) {
        if (width > 700 && height > 600) expect(sizes[0]).toBe(sizes[1]);
        else { expect(sizes[0]).toBe(20); expect(sizes[1]).toBeCloseTo(width < 700 ? 34 : 59.08, 4); }
        expect(Math.abs(gaps[0] - gaps[1])).toBeLessThan(1);
      }
    }
  }
  console.log(`TITLE-MEASUREMENTS ${info.project.name} ${JSON.stringify(measurements)}`);
});
