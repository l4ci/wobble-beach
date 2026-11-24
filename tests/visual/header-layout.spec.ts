import { expect, test, type Locator, type Page } from '@playwright/test';
import { PRESETS } from './presets';
import { finishAnimations } from './scenarios';
import { waitForBuildBoot } from './wait-for-state';
import { openPlay } from './menu-entry';

async function boot(page: Page) {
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
  // The page reports the new size as soon as setViewportSize resolves, but Chromium fires the native
  // resize event only in its next rendering frame, which a loaded gate delayed past 5 s (#1310).
  // Wait for the reported size, then deliver the resize the app listens for and give it one tick.
  const size = page.viewportSize()!;
  await expect.poll(() => page.evaluate(() => [innerWidth, innerHeight, visualViewport?.width ?? innerWidth, visualViewport?.height ?? innerHeight]))
    .toEqual([size.width, size.height, size.width, size.height]);
  const followed = await page.evaluate(() => {
    dispatchEvent(new Event('resize'));
    window.__tick(1);
    const body = document.body.getBoundingClientRect();
    return Math.abs(body.width - innerWidth) < 1 && Math.abs(body.height - innerHeight) < 1;
  });
  expect(followed, `the app follows a ${size.width}x${size.height} viewport in one tick`).toBe(true);
  await finishAnimations(page);
  await page.evaluate(() => document.fonts.ready);
}

const screens = [
  { mode: '', root: '#m-sub', title: '.mode-heading', content: '.cards', first: '.weekly-event', last: '.online-card' },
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
    await openPlay(page);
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

// #1330 review: with the Ranked card the desktop lobby's frame cut "Raum erstellen" through its button. Geometry, not pixels:
// at 1280x800, without scrolling, every primary button of the lobby and the card around it are wholly inside the viewport and
// inside the visible part of the cards' scroll frame, and a click at the button's centre reaches it. 960x780 is the smallest
// viewport of the two-column layout (online.css), so its boundary is held too.
for (const [width, height] of [[1280, 800], [960, 780]] as const) test(`online lobby: every primary button and its card are fully inside the ${width}x${height} frame @desktop @mobile`, async ({ page }, info) => {
  await page.setViewportSize({ width, height });
  await boot(page);
  await openPlay(page);
  await page.click('#oc-friend');
  await settle(page);
  const buttons = await page.locator('#m-online .olcard .go').evaluateAll(els => els.map(el => {
    const r = el.getBoundingClientRect(), frame = el.closest('.olwrap')!.getBoundingClientRect(), card = el.closest('.olcard')!.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return {
      id: el.id, box: [r.left, r.top, r.right, r.bottom].map(Math.round), frame: [frame.top, frame.bottom].map(Math.round),
      card: [card.top, card.bottom].map(Math.round),
      // The whole card, not only the button: font metrics differ by platform (the refs are macOS), and a card whose edge
      // the frame cuts leaves its button a few pixels from being cut on another machine.
      inside: r.height > 0 && card.left >= 0 && card.right <= innerWidth && card.top >= Math.max(0, frame.top) && card.bottom <= Math.min(innerHeight, frame.bottom),
      reached: hit === el || el.contains(hit),
    };
  }));
  console.log(`LOBBY-BUTTONS ${info.project.name} ${width}x${height} ${JSON.stringify(buttons)}`);
  expect(buttons.map(b => b.id)).toEqual(['ol-create', 'ol-join']);
  for (const b of buttons) expect(b, `${b.id} inside the frame and reachable`).toMatchObject({ inside: true, reached: true });
});

test('header flow: visible content follows the complete title at every height @desktop @mobile', async ({ page }, info) => {
  await boot(page);
  const measurements: object[] = [];
  for (const screen of screens) {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/dist/index.html?wbdebug=1');
    await waitForBuildBoot(page, test.info().timeout);
    await page.evaluate(() => window.__tick(1));
    await openPlay(page);
    // The Online card starts Quick-Match (status) or opens the lobby (online); the other modes are tiles.
    if (screen.mode) await page.click(screen.mode === 'status' ? '#oc-quick' : screen.mode === 'online' ? '#oc-friend' : `.modebtn[data-mode="${screen.mode}"]`);
    for (const width of [1280, 844, 390]) {
      const gaps: number[] = [];
      for (const height of [480, 520, 600, 800, 1100, 1200]) {
        await page.setViewportSize({ width, height });
        await settle(page);
        const geometry = await page.locator(screen.root).evaluate((root, s) => {
          const title = root.querySelector(s.title)!.getBoundingClientRect();
          const content = root.querySelector<HTMLElement>(s.content)!;
          content.scrollTop = 0;
          const firstElement = root.querySelector(s.first)!;
          const first = firstElement.getBoundingClientRect();
          const scroll = content.getBoundingClientRect();
          // The event is prepended to the real mode-card scroll surface. Measuring
          // the older .group skips it and reports the event's height as title gap.
          let event = null;
          if (!s.mode) {
            const toggle = firstElement.querySelector('#weekly-event-toggle')!;
            const button = toggle.getBoundingClientRect();
            const left = Math.max(button.left, scroll.left, 0), right = Math.min(button.right, scroll.right, innerWidth);
            const top = Math.max(button.top, scroll.top, 0), bottom = Math.min(button.bottom, scroll.bottom, innerHeight);
            const hit = document.elementFromPoint((left + right) / 2, (top + bottom) / 2);
            event = {
              actualFirstChild: content.firstElementChild === firstElement,
              inScrollSurface: firstElement.parentElement === content && ['auto', 'scroll'].includes(getComputedStyle(content).overflowY),
              topClearance: first.top - scroll.top,
              bottomClearance: Math.min(scroll.bottom, innerHeight) - first.bottom,
              visibleArea: Math.max(0, Math.min(first.right, scroll.right, innerWidth) - Math.max(first.left, scroll.left, 0))
                * Math.max(0, Math.min(first.bottom, scroll.bottom, innerHeight) - Math.max(first.top, scroll.top, 0)),
              toggleVisibleArea: Math.max(0, right - left) * Math.max(0, bottom - top),
              toggleFullyVisible: button.left >= Math.max(scroll.left, 0) && button.right <= Math.min(scroll.right, innerWidth)
                && button.top >= Math.max(scroll.top, 0) && button.bottom <= Math.min(scroll.bottom, innerHeight),
              toggleHeight: button.height,
              toggleHit: hit === toggle || toggle.contains(hit),
            };
          }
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
            controlsBottom: Math.max(back.bottom, settings.bottom), settingsRight: settings.right, width: innerWidth, event };
        }, screen);
        gaps.push(geometry.gap);
        if (!process.env.MEASURE_HEADERS) {
          expect(geometry.gap, `${screen.mode || 'modes'} ${width}x${height}`).toBeGreaterThanOrEqual(4);
          expect(geometry.gap, `${screen.mode || 'modes'} ${width}x${height}`).toBeLessThanOrEqual(36);
          expect(geometry.titleTop).toBeGreaterThanOrEqual(geometry.controlsBottom + 4);
          expect(geometry.width - geometry.settingsRight).toBeLessThanOrEqual(24);
          if (!screen.mode) {
            expect(geometry.event!.actualFirstChild).toBe(true);
            expect(geometry.event!.inScrollSurface).toBe(true);
            expect(geometry.event!.topClearance).toBeGreaterThanOrEqual(0);
            expect(geometry.event!.bottomClearance).toBeGreaterThanOrEqual(0);
            expect(geometry.event!.visibleArea).toBeGreaterThan(0);
            expect(geometry.event!.toggleVisibleArea).toBeGreaterThan(0);
            expect(geometry.event!.toggleFullyVisible).toBe(true);
            expect(geometry.event!.toggleHeight).toBeGreaterThanOrEqual(32);
            expect(geometry.event!.toggleHit).toBe(true);
          }
          const last = page.locator(screen.root).locator(screen.last);
          await page.locator(screen.root).locator(screen.content).evaluate(el => { el.scrollTop = el.scrollHeight; });
          const bounds = await last.boundingBox();
          const scroll = await page.locator(screen.root).locator(screen.content).boundingBox();
          expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(scroll!.y + scroll!.height + 1);
        }
      }
      measurements.push({ screen: screen.mode || 'modes', width, gaps, minGap: Math.min(...gaps), maxGap: Math.max(...gaps) });
      if (!process.env.MEASURE_HEADERS) expect(Math.max(...gaps) - Math.min(...gaps)).toBeLessThan(1);
    }
  }
  console.log(`HEADER-MEASUREMENTS ${info.project.name} ${JSON.stringify(measurements)}`);
});

test('match titles: desktop shares a size and fits long names without changing compact type @desktop @mobile', async ({ page }, info) => {
  await boot(page);
  await openPlay(page);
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
          // Where the title font puts its baseline in a line of pure text: a zero-size inline-block sits on it.
          el.innerHTML = '<i><span style="display:inline-block;width:0;height:0"></span>BeachVolleyPlayerX</i><small>Match setup</small>';
          const style = getComputedStyle(el);
          const lineHeight = parseFloat(style.lineHeight);
          const textAbove = el.querySelector('span')!.offsetTop - parseFloat(style.paddingTop); // offsetTop ignores the title's rotate(-3deg)
          el.innerHTML = `<i>${'BeachVolleyPlayerX'}</i> vs <em>${args.bot ? '<span class="inline-icon" data-icon="achievement:robot"></span> ' : ''}${'BeachVolleyPlayerX'}${args.bot ? ` (${args.locale === 'de' ? 'Schwer' : 'Medium'})` : ''}</em><small>Match setup</small>`;
          // Decision of 2026-11-23 on #1107 (accept the growth): the drawn robot is an inline-block 1em tall, lowered by its
          // vertical-align (-.125em), and reaches above the text's half of the line-height, so the one line grows by about 5 px
          // (41.7 instead of 36.6 at 1280x800). A single line is the text's part above the baseline or each mark's, whichever
          // is taller, plus the same below; a wrap to a second line still fails.
          let above = textAbove, below = lineHeight - textAbove;
          for (const mark of el.querySelectorAll<HTMLElement>('.inline-icon')) {
            const markStyle = getComputedStyle(mark);
            const drop = -parseFloat(markStyle.verticalAlign);
            above = Math.max(above, parseFloat(markStyle.height) - drop);
            below = Math.max(below, drop);
          }
          const title = el.getBoundingClientRect();
          const names = [...el.querySelectorAll('i,em')].map(name => { const r = document.createRange(); r.selectNodeContents(name); return r.getBoundingClientRect(); });
          return { size: parseFloat(getComputedStyle(el).fontSize), gap: document.querySelector('#m-step2 .setup')!.getBoundingClientRect().top - title.bottom,
            left: Math.min(...names.map(r => r.left)), right: Math.max(...names.map(r => r.right)),
            height: el.clientHeight, singleLineHeight: above + below + el.querySelector<HTMLElement>('small')!.offsetHeight + 6 };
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
        else { expect(sizes[0]).toBe(20); expect(sizes[1]).toBeCloseTo(34, 4); }
        expect(Math.abs(gaps[0] - gaps[1])).toBeLessThan(1);
      }
    }
  }
  console.log(`TITLE-MEASUREMENTS ${info.project.name} ${JSON.stringify(measurements)}`);
});
