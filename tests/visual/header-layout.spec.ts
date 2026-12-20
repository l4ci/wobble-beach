import { seedPage } from './boot-page';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { PRESETS } from './presets';
import { finishAnimations } from './scenarios';
import { waitForBuildBoot } from './wait-for-state';
import { openPlay } from './menu-entry';

async function boot(page: Page) {
  await seedPage(page, { preset: PRESETS.player, clock: 'deterministic' });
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
  { mode: '', root: '#m-sub', title: '.mode-heading', content: '.cards', first: '.weekly-event', last: '#mg-local', back: '#m-sub-back' },
  { mode: 'online', root: '#cardwrap', title: '.ptitle', content: '#m-online', first: '.olcard', last: '#ol-join', back: '#ol-back' },
  // Online status is a board card too (#1623): the ribbon heads it, the held Quick-Match search opens on the ball spinner.
  { mode: 'status', root: '#cardwrap', title: '.ptitle', content: '#m-online-status', first: '#os-spinner .ws-ball', last: '#os-title', back: '#os-back' },
  // Match setup is a card (#1441): the card scrolls inside #cardwrap, the VS bar heads it and its X is the back control.
  { mode: 'bot', root: '#cardwrap', title: '#m-vs', content: '#m-step2', first: '#m-game', last: '#c-diff', back: '#m-back' },
  { mode: '2p', root: '#cardwrap', title: '#m-vs', content: '#m-step2', first: '#m-game', last: '#m-slots .slot:last-child', back: '#m-back' },
  { mode: 'tournament', root: '#cardwrap', title: '#t-head', content: '#m-tour', first: '.tour-rules', last: '#t-players .slot:last-child', back: '#t-back' },
];

for (const mode of ['bot', '2p', 'tournament']) {
  test(`short landscape setup: ${mode} controls remain visible and operable @desktop @mobile`, async ({ page }, info) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await boot(page);
    await openPlay(page);
    await page.click(`.modebtn[data-mode="${mode}"]`);
    const root = page.locator(mode === 'tournament' ? '#m-tour' : '#m-step2');
    // Both setup cards scroll inside the shared board.
    const scroller = async () => root.evaluate(el => {
      const area = el as HTMLElement;
      return { height: area.clientHeight, scrollHeight: area.scrollHeight };
    });
    async function revealAndCheck(target: Locator) {
      await target.evaluate(el => {
        const root = el.closest<HTMLElement>('#m-step2,#m-tour')!;
        const area = root;
        const bounds = area.getBoundingClientRect(), control = el.getBoundingClientRect();
        area.scrollTop += control.top - bounds.top - (bounds.height - control.height) / 2;
      });
      await expect.poll(() => target.evaluate(el => {
        window.__tick(1);
        const root = el.closest<HTMLElement>('#m-step2,#m-tour')!;
        const area = root;
        const bounds = area.getBoundingClientRect(), control = el.getBoundingClientRect();
        const back = root.querySelector('.pclose')!.getBoundingClientRect();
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
      if (mode === 'tournament') {
        const combo = sets.getByRole('combobox');
        await revealAndCheck(combo);
        await combo.click(); await sets.getByRole('option', { name: 'Best of 5', exact: true }).click();
        await expect(combo).toContainText('Best of 5');
      } else {
        const optionText = await sets.locator('button:not(.on)').last().innerText();
        const option = sets.getByRole('button', { name: optionText, exact: true });
        await revealAndCheck(option); await option.click(); await expect(option).toHaveClass(/\bon\b/);
      }
      const last = root.locator(`${mode === 'tournament' ? '#t-players' : ':scope > :is(.sect,.slots)'} button:visible:enabled:not([aria-disabled="true"])`).last();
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
      await revealAndCheck(root.locator(mode === 'tournament' ? '#t-start' : '#m-play').last());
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
  const buttons = await page.locator('#m-online .olcard .btn').evaluateAll(els => els.map(el => {
    const r = el.getBoundingClientRect(), frame = el.closest('#m-online')!.getBoundingClientRect(), card = el.closest('.olcard')!.getBoundingClientRect();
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
    // Hold the signaling connection before a response so the search stays in its waiting state in every engine (as header-room).
    if (screen.mode === 'status') {
      await page.routeWebSocket(/.*/, () => {});
    }
    await openPlay(page);
    // The Online card starts Quick-Match (status) or opens the lobby (online); the other modes are tiles.
    if (screen.mode) await page.click(screen.mode === 'status' ? '#oc-quick' : screen.mode === 'online' ? '#oc-friend' : `.modebtn[data-mode="${screen.mode}"]`);
    for (const width of [1280, 844, 390]) {
      const gaps: number[] = [];
      for (const height of [480, 520, 600, 800, 1100, 1200]) {
        await page.setViewportSize({ width, height });
        await settle(page);
        const geometry = await page.locator(screen.root).evaluate((root, s) => {
          // Reset the scroll before reading the title: the match-setup card scrolls its VS bar with the rows (#1441).
          const content = root.querySelector<HTMLElement>(s.content)!;
          content.scrollTop = 0;
          const title = root.querySelector(s.title)!.getBoundingClientRect();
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
          const back = root.querySelector(s.back)!.getBoundingClientRect();
          const settings = document.querySelector('#settings-button')!.getBoundingClientRect();
          const walker = document.createTreeWalker(root.querySelector(s.title)!, NodeFilter.SHOW_TEXT);
          const ink: DOMRect[] = [];
          while (walker.nextNode()) {
            if (!walker.currentNode.textContent?.trim()) continue;
            const range = document.createRange(); range.selectNodeContents(walker.currentNode);
            ink.push(...range.getClientRects());
          }
          // Shortest edge-to-edge distance of two boxes; negative when they overlap.
          const apart = (a: DOMRect, b: DOMRect) => Math.max(a.left - b.right, b.left - a.right, a.top - b.bottom, b.top - a.bottom);
          const k = Number.parseFloat(getComputedStyle(document.body).getPropertyValue('--ui-scale')) || 1;   // the menu factor (#2584): rects are in window pixels
          return { k, gap: first.top - title.bottom, contentTop: content.getBoundingClientRect().top, titleTop: Math.min(...ink.map(r => r.top)),
            controlsBottom: Math.max(back.bottom, settings.bottom), settingsRight: settings.right, backRight: back.right, width: innerWidth, event,
            clearance: { titleBack: apart(title, back), titleSettings: apart(title, settings), backSettings: apart(back, settings) } };
        }, screen);
        gaps.push(geometry.gap / geometry.k);   // the title gap is one length in the menu's own pixels: the window height changes the factor (#2584)
        if (!process.env.MEASURE_HEADERS) {
          expect(geometry.gap, `${screen.mode || 'modes'} ${width}x${height}`).toBeGreaterThanOrEqual(4);
          expect(geometry.gap, `${screen.mode || 'modes'} ${width}x${height}`).toBeLessThanOrEqual(36 * geometry.k);
          const at = `${screen.mode || 'modes'} ${width}x${height}`;
          if (screen.mode === 'online' || screen.mode === 'status') {
            // The lobby and status boards' ribbon sits level with its X (#1204 T9, T10), so the title is beside the controls, not below them:
            // ribbon, X and settings button keep the same 4 px clearance from each other.
            expect(geometry.clearance.titleBack, `${at} ribbon to X`).toBeGreaterThanOrEqual(4);
            expect(geometry.clearance.titleSettings, `${at} ribbon to settings`).toBeGreaterThanOrEqual(4);
            expect(geometry.clearance.backSettings, `${at} X to settings`).toBeGreaterThanOrEqual(4);
          } else expect(geometry.titleTop, at).toBeGreaterThanOrEqual(geometry.controlsBottom + 4);
          // The play screen's Back X holds the top-right corner and the gear sits left of it (#2309); elsewhere the gear holds the corner.
          if (!screen.mode) {
            expect(geometry.width - geometry.backRight, `${at} X in the corner`).toBeLessThanOrEqual(24 * geometry.k);
            expect(geometry.clearance.backSettings, `${at} X to settings`).toBeGreaterThanOrEqual(4);
          } else expect(geometry.width - geometry.settingsRight).toBeLessThanOrEqual(24);   // the gear is outside #menu and keeps its 12 px corner offset at every factor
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

test('match titles: the VS bar keeps one size for bot and human sides, one name line with its mark, and fits inside the board @desktop @mobile', async ({ page }, info) => {
  await boot(page);
  await openPlay(page);
  await page.click('.modebtn[data-mode="bot"]');
  const measurements: object[] = [];
  for (const locale of ['de', 'en']) {
    for (const [width, height] of [[1280, 800], [1024, 768], [844, 390], [390, 844], [375, 667], [320, 568]]) {
      await page.setViewportSize({ width, height });
      await settle(page);
      const sizes: number[] = [];
      const gaps: number[] = [];
      const fits: boolean[] = [];
      for (const bot of [true, false]) {
        const geometry = await page.locator('#m-vs').evaluate((el, args) => {
          el.classList.toggle('bot-vs', args.bot);
          // The markup match-setup.ts renders (#1441): mark + name on one line, level or difficulty below.
          const plate = (mark: string, name: string, detail: string) => `<span class="pl"><i class="dot" style="background:#e63946"></i><span class="pn"><span class="pname"><span class="inline-icon" data-icon="${mark}"></span><b>${name}</b></span><small>${detail}</small></span></span>`;
          const right = args.bot ? plate('achievement:robot', 'Asynchroner Prakti', args.locale === 'de' ? 'Mittel' : 'Medium') : plate('flag:NL', 'BeachVolleyPlayerX', 'Lv 12');
          el.innerHTML = `${plate('flag:DE', 'Volker', 'Lv 1')}<span class="vsx">vs</span>${right}`;
          const bar = el.getBoundingClientRect(), board = document.querySelector('#cardwrap')!.getBoundingClientRect();
          const plates = [...el.querySelectorAll('.pl')].map(pl => {
            const name = pl.querySelector('.pname b')!, range = document.createRange(); range.selectNodeContents(name);
            const nameBox = name.getBoundingClientRect(), mark = pl.querySelector('.pname .inline-icon')!.getBoundingClientRect(), detail = pl.querySelector('small')!.getBoundingClientRect();
            const lines = new Set([...range.getClientRects()].filter(r => r.width > 0).map(r => Math.round(r.top))).size;
            const markMid = (mark.top + mark.bottom) / 2;
            return { lines, markOnNameLine: markMid > nameBox.top && markMid < nameBox.bottom && mark.right <= nameBox.left + 1, detailBelow: detail.top >= nameBox.bottom - 1,
              box: pl.getBoundingClientRect() };
          });
          return { size: parseFloat(getComputedStyle(el.querySelector('.pl b')!).fontSize), gap: document.querySelector('#m-step2 #m-game')!.getBoundingClientRect().top - bar.bottom,
            left: Math.min(...plates.map(p => p.box.left)), right: Math.max(...plates.map(p => p.box.right)), boardLeft: board.left, boardRight: board.right,
            overflow: el.scrollWidth - el.clientWidth, lines: plates.map(p => p.lines), markOnNameLine: plates.map(p => p.markOnNameLine), detailBelow: plates.map(p => p.detailBelow) };
        }, { bot, locale });
        sizes.push(geometry.size); gaps.push(geometry.gap);
        fits.push(geometry.left >= geometry.boardLeft && geometry.right <= geometry.boardRight && geometry.overflow <= 0);
        if (!process.env.MEASURE_HEADERS) {
          const at = `${locale} ${width}x${height} ${bot ? 'bot' : '2p'}`;
          expect(geometry.lines, `${at}: each name on one line`).toEqual([1, 1]);
          expect(geometry.markOnNameLine, `${at}: the mark sits on the name line, before the name`).toEqual([true, true]);
          expect(geometry.detailBelow, `${at}: level or difficulty on its own line below the name`).toEqual([true, true]);
          expect(geometry.left, at).toBeGreaterThanOrEqual(Math.max(0, geometry.boardLeft));
          expect(geometry.right, at).toBeLessThanOrEqual(Math.min(width, geometry.boardRight));
          expect(geometry.overflow, at).toBeLessThanOrEqual(0);
          expect(geometry.gap, at).toBeGreaterThanOrEqual(0);
        }
      }
      measurements.push({ locale, width, height, sizes, gaps, fits });
      if (!process.env.MEASURE_HEADERS) {
        expect(sizes[0]).toBe(sizes[1]);
        expect(Math.abs(gaps[0] - gaps[1])).toBeLessThan(1);
      }
    }
  }
  console.log(`TITLE-MEASUREMENTS ${info.project.name} ${JSON.stringify(measurements)}`);
});
