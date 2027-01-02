import { openCase as navigateCase } from './open-case';
import { expect, test, type FrameLocator, type Page } from '../support/test';
import { openVerifiedFrame } from './verified-frame';
import { expectPx } from './scale';
import { screenMeta } from '../../src/config/screens';
import { focusMark } from '../support/focus-mark';
import { atRest } from '../support/rest';

// The shared card frame (#1112): the beach-board panel, its ribbon title and the inner scroll.
// Values come from the approved mockup docs/design/2026-11-15-overlay-game-feel.html.
// Runs in the ui-library config's chromium project only: it reads computed styles and layout from the library frame, which the
// other engines do not add information to (pixel parity across engines is the compare scenarios' job).
async function open(page: Page, id: string, viewport: string): Promise<FrameLocator> {
  return navigateCase(page, id, { query: `&verify=off&viewport=${viewport}` });
}

const luminance = (rgb: string): number => {
  const channels = rgb.startsWith('#') ? [1, 3, 5].map(i => parseInt(rgb.slice(i, i + 2), 16)) : (rgb.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
  const [r, g, b] = channels.map(v => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const contrast = (a: string, b: string): number => { const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (hi! + 0.05) / (lo! + 0.05); };

for (const viewport of ['1280x800', '844x390', '320x568']) {
  test(`the credits card is the sand board with a ribbon title at ${viewport}`, async ({ page }) => {
    const frame = await open(page, 'credits', viewport);
    const facts = await frame.locator('#cardwrap').evaluate(card => {
      const css = getComputedStyle(card), menu = document.getElementById('menu')!;
      const dim = getComputedStyle(menu, '::before').content !== 'none' ? getComputedStyle(menu, '::before') : getComputedStyle(menu);
      const title = document.querySelector<HTMLElement>('.ptitle')!, h1 = document.getElementById('m-title')!;
      const panel = card.getBoundingClientRect(), ribbon = title.getBoundingClientRect();
      return {
        overflowY: css.overflowY, backgroundImage: css.backgroundImage, edge: `${Math.round(parseFloat(css.borderTopWidth) * (Number.parseFloat(getComputedStyle(document.body).getPropertyValue('--ui-scale')) || 1))}px`,   // the layout snapped the 4px border times the factor down to whole window pixels; the computed value is that over the zoom (#2584)
        k: Number.parseFloat(getComputedStyle(document.body).getPropertyValue('--ui-scale')) || 1, radius: css.borderTopLeftRadius,
        overlay: dim.backgroundColor, blur: [dim.backdropFilter, css.backdropFilter, dim.filter], ribbonAbove: ribbon.top < panel.top, ribbonInside: ribbon.left >= panel.left && ribbon.right <= panel.right,
        panelTop: panel.top, panelBottom: panel.bottom, viewport: innerHeight,
        titleColor: getComputedStyle(h1).color, ribbonFill: getComputedStyle(h1).backgroundColor, bodyColor: getComputedStyle(document.querySelector('#m-credits p:not(.big)')!).color,
      };
    });
    expect(facts.overflowY, '#cardwrap is the frame, not the scroller').toBe('visible');
    expect(facts.backgroundImage).toContain('rgb(244, 226, 184)');
    expect(facts.edge, 'the 4px border floors to whole window pixels at the factor').toBe(`${Math.floor(4 * facts.k)}px`);
    expect(facts.radius).toBe('22px');
    expect(facts.overlay).toBe('rgba(18, 24, 52, 0.55)');
    for (const f of facts.blur) expect(f === 'none' || f === '' || f === undefined).toBe(true);
    expect(facts.ribbonAbove, 'the ribbon overlaps the top edge').toBe(true);
    expect(facts.ribbonInside).toBe(true);
    expect(facts.panelTop, 'room for the ribbon above the panel').toBeGreaterThanOrEqual(22);
    expect(facts.panelBottom).toBeLessThanOrEqual(facts.viewport);
    expect(contrast(facts.titleColor, facts.ribbonFill), 'title on ribbon').toBeGreaterThanOrEqual(3);
    expect(contrast(facts.bodyColor, '#f4e2b8'), 'body on sand').toBeGreaterThanOrEqual(4.5);
  });
}

test('the card body scrolls inside the panel while the ribbon stays put', async ({ page }) => {
  const frame = await open(page, 'credits', '844x400');
  const result = await frame.locator('.cv:not([hidden])').evaluate(async cv => {
    const ribbon = document.querySelector('.ptitle')!.getBoundingClientRect();
    const before = { top: ribbon.top, left: ribbon.left };
    const css = getComputedStyle(cv);
    const scrolls = cv.scrollHeight > cv.clientHeight;
    cv.scrollTop = cv.scrollHeight;
    await new Promise(requestAnimationFrame);
    const after = document.querySelector('.ptitle')!.getBoundingClientRect();
    return { overflowY: css.overflowY, scrolls, scrolled: cv.scrollTop > 0, moved: after.top !== before.top || after.left !== before.left };
  });
  expect(result.overflowY).toBe('auto');
  expect(result.scrolls, 'a short viewport makes the body overflow').toBe(true);
  expect(result.scrolled).toBe(true);
  expect(result.moved).toBe(false);
});

test('a card with an empty title shows no ribbon', async ({ page }) => {
  const frame = await open(page, 'panel-no-title', '1280x800');
  await expect(frame.locator('#m-title')).toHaveText('');
  await expect(frame.locator('.ptitle')).toBeHidden();
});

// Close X (#1112): every card screen shows its own Back button as the X at the panel corner.
const CARD_CASES: Array<[string, string]> = [   // [screen, library case]
  ['settings', 'settings-default'], ['replays', 'replays-list'], ['credits', 'credits'],
  ['quests', 'quests-loading'], ['news', 'news'], ['profile', 'profile-settings'], ['admin', 'admin-status'], ['not-found', 'not-found'],
  ['leaderboard', 'leaderboard'], ['player', 'player'], ['own-profile', 'own-profile'], ['account', 'account-form'], ['new-profile', 'profile-new'],
];
const SCREEN_OF: Record<string, Parameters<typeof screenMeta>[0]> = {
  settings: 'm-settings', replays: 'm-replays', credits: 'm-credits', quests: 'm-quests-screen', news: 'm-news', profile: 'm-profile', admin: 'm-admin', 'not-found': 'm-notfound', 'own-profile': 'm-me', account: 'm-account', 'new-profile': 'm-newprofile', leaderboard: 'm-leaderboard', player: 'm-player',
};
for (const [name, id] of CARD_CASES) {
  test(`${name}: the X sits at the panel corner, has a name and is the only close control`, async ({ page }) => {
    const frame = await open(page, id, '1280x800');
    const facts = await frame.locator('#cardwrap').evaluate(card => {
      const x = card.querySelector<HTMLElement>('.cv:not([hidden]) .pclose');
      if (!x) return null;
      const panel = card.getBoundingClientRect(), box = x.getBoundingClientRect();
      const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      const footerCloses = [...card.querySelectorAll('.cv:not([hidden]) .actions:not([hidden])')].map(a => a.querySelector('#' + CSS.escape(x.id)) !== null || a.querySelectorAll('button').length === 0);
      return { id: x.id, name: (x.textContent ?? '').trim(), k: Number.parseFloat(getComputedStyle(document.body).getPropertyValue('--ui-scale')) || 1, dx: panel.right - box.right, dy: box.top - panel.top, size: [box.width, box.height], hit: hit === x, footerCloses, back: x.matches('.cv > .pclose') };
    });
    expect(facts, `.pclose in ${id}`).not.toBeNull();
    expect(facts!.name.length, 'accessible name').toBeGreaterThan(0);
    expect(facts!.id, 'the X is the screen\'s own registered back button').toBe(screenMeta(SCREEN_OF[name]!).backButton);
    // 8 / 12 px and a 32 px X in the menu's own lengths (#2584): window pixels are the factor times that, within a pixel of rounding.
    if (facts!.k === 1) {
      expect([Math.round(facts!.dx), Math.round(facts!.dy)], 'same offset from the panel corner').toEqual([-8, -12]);
      expect(facts!.size.map(Math.round)).toEqual([32, 32]);
    } else {
      // Measured at 1280x800 (factor 1.2): the corner offset is up to 0.79 px off 8 x 1.2 and 12 x 1.2 (borders snap to whole window pixels), the size is within 0.01 px.
      expectPx(facts!.dx, -8, facts!.k, 'X offset x', 1); expectPx(facts!.dy, -12, facts!.k, 'X offset y', 1);
      expectPx(facts!.size[0], 32, facts!.k, 'X width', 0.05); expectPx(facts!.size[1], 32, facts!.k, 'X height', 0.05);
    }
    expect(facts!.hit, 'the X is on top and not clipped by the scrolling card').toBe(true);
    expect(facts!.back, 'a direct child of the card, outside .actions').toBe(true);
    expect(facts!.footerCloses.some(Boolean), 'no footer holds only the close button').toBe(false);
  });
}

test('the X stays at the corner while the card body scrolls', async ({ page }) => {
  const frame = await open(page, 'credits', '844x400');
  const moved = await frame.locator('.cv:not([hidden])').evaluate(async cv => {
    const x = cv.querySelector('.pclose')!, before = x.getBoundingClientRect().top;
    cv.scrollTop = cv.scrollHeight; await new Promise(requestAnimationFrame);
    return x.getBoundingClientRect().top !== before;
  });
  expect(moved).toBe(false);
});

test('onboarding shows the X on its inner views only; the wardrobe sheet has the X and keeps its own frame', async ({ page }) => {
  const onboarding = await open(page, 'onboarding', '1280x800');
  // The start view has nothing to go back to; the profile and login views wear the one Back control (#2309).
  await expect(onboarding.locator('#ob-start')).toBeVisible();
  await expect(onboarding.locator('.pclose:visible')).toHaveCount(0);
  await onboarding.locator('#ob-new').click();
  await expect(onboarding.locator('.pclose:visible')).toHaveCount(1);
  await expect(onboarding.locator('#ob-profile > #ob-back.pclose')).toBeVisible();
  const wardrobe = await open(page, 'wardrobe-owned', '1280x800');
  await expect(wardrobe.locator('.pclose')).toHaveCount(1);
  const card = wardrobe.locator('#cardwrap');
  await expect(card).toHaveCSS('background-color', 'rgb(244, 226, 184)');
  await expect(card).toHaveCSS('border-top-left-radius', '28px');
});

// Secondary text sits directly on the sand: it must meet 4.5:1 on both stops of the board gradient (mockup --text-hint).
const HINTS: Array<[string, string]> = [['credits', '#m-credits h3'], ['news', '#m-news-date'], ['stats-achievements', '#pf-achcount']];
for (const [id, selector] of HINTS) {
  test(`${id}: hint text ${selector} has 4.5:1 on both sand stops`, async ({ page }) => {
    const frame = await open(page, id, '1280x800');
    const color = await frame.locator(selector).first().evaluate(el => getComputedStyle(el).color);
    expect(contrast(color, '#f4e2b8'), 'on the light stop').toBeGreaterThanOrEqual(4.5);
    expect(contrast(color, '#e9d09a'), 'on the shaded stop').toBeGreaterThanOrEqual(4.5);
  });
}

// The profile editor fits at 1280x800 and at 844x390 (251/251px), so the footer would never have to stick there. It overflows at
// 568x320 (421/234) and at 320x480 (459/394), so those are the sizes where the footer has work to do.
for (const viewport of ['568x320', '320x480']) {
  test(`the sticky footer keeps the panel fill while the card scrolls, and nested rows stay in the flow at ${viewport}`, async ({ page }) => {
    const frame = await open(page, 'profile-settings', viewport);
    const facts = await frame.locator('.cv:not([hidden])').evaluate(async cv => {
      const overflow = cv.scrollHeight - cv.clientHeight;   // a card that fits would pass with a static footer
      cv.scrollTop = Math.floor(cv.scrollHeight / 2); await new Promise(requestAnimationFrame);
      const footer = cv.querySelector<HTMLElement>(':scope > .actions')!, css = getComputedStyle(footer);
      const nested = [...cv.querySelectorAll<HTMLElement>('.actions')].filter(a => a !== footer).map(a => getComputedStyle(a).position);
      return { overflow, scrolled: cv.scrollTop, bg: css.backgroundColor, position: css.position, atBottom: Math.round(footer.getBoundingClientRect().bottom - cv.getBoundingClientRect().bottom), nested };
    });
    expect(facts.overflow, 'the card overflows, so the footer has something to stay above').toBeGreaterThan(0);
    expect(facts.scrolled, 'the card scrolled').toBeGreaterThan(0);
    expect(facts.position).toBe('sticky');
    expect(facts.bg).toBe('rgb(233, 208, 154)');
    expect(facts.atBottom).toBeLessThanOrEqual(0);
    expect(facts.nested.every(p => p !== 'sticky')).toBe(true);
  });
}

// The #menu .cv focus rule in match-setup.css once outranked the X's own ring; since #2321 the X recolours its border and has no ring.
for (const [name, id] of CARD_CASES.filter(([n]) => ['credits', 'settings', 'news'].includes(n))) {
  test(`${name}: the focused close X recolours its border, no ring`, async ({ page }) => {
    const frame = await open(page, id, '1280x800');
    const x = frame.locator('#cardwrap .cv:not([hidden]) .pclose');
    await x.focus();
    expect(await x.evaluate(el => el.matches(':focus-visible'))).toBe(true);
    expect(await focusMark(x)).toBe('edge');
  });
}

test('the danger link in the profile footer has 4.5:1 on both sand stops', async ({ page }) => {
  const frame = await open(page, 'profile-settings', '1280x800');
  const color = await frame.locator('.cv:not([hidden]) > .actions .danger').first().evaluate(el => getComputedStyle(el).color);
  expect(contrast(color, '#f4e2b8'), 'on the light stop').toBeGreaterThanOrEqual(4.5);
  expect(contrast(color, '#e9d09a'), 'on the shaded footer').toBeGreaterThanOrEqual(4.5);
});


// #1562: CDP overrides the actual CSS env() values; no duplicated layout or test-only production CSS.
// Direct production-preview pages let the emulated insets apply to the same viewport as the controls.
for (const viewport of [{ width: 390, height: 844 }, { width: 844, height: 390 }, { width: 1280, height: 800 }]) {
  for (const [id, selectors] of [
    ['home-pad-navigation', '#m-profile1, #m-gold, #settings-button, .home-rail button, .home-quick button, .home-nav button'],
    ['settings-default', '#settings-button, #m-settings-back, #settings-tab-general'],
    ['pause-overview', '#p-resume, #p-settings, #p-main, #p-close'],
    ['canvas-hud', '#menubtn, #settings-button, #help'],
    ['mode-select', '#m-sub button'],
    ['tournament-setup', '#m-tour button, #m-tour input'],
    ['online-lobby', '#m-online button, #m-online input'],
    ['online-status-views', '#m-online-status button, #m-online-status input'],
    ['setup-bot', '#m-step2 button, #m-step2 input'],
    ['wardrobe-sheet', '#m-inventory button'],
    ['onboarding', '#m-onboard button, #m-onboard input, #m-onboard a'],
    ['tilt-hud', '#tilthud button'],
    ['online-quick-bar', '#online-quick-bar button'],
    ['weekly-event-supported', '#weekly-event-details button, #weekly-event-details input'],
    ['replay-viewer', '#m-replay-viewer button, #replay-timeline'],
    ['online-end', '#online-end button'],
    ['feedback-toast', '#toast .toast-item'],
    ['reaction-picker-touch', '#react-btn, .reaction-wheel.touch .reaction-slot'],
  ]) {
    test(`safe area #1562: ${id} controls clear all edges at ${viewport.width}x${viewport.height}`, async ({ page, context }) => {
      await page.setViewportSize(viewport);
      const cdp = await context.newCDPSession(page);
      const insets = { top: 59, right: 59, bottom: 34, left: 47 };
      await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets });
      await page.addInitScript(() => {
        window.addEventListener('message', event => {
          if (event.data?.channel === 'wb-ui-library' && event.data.type === 'rendered') document.body.dataset.safeReady = '1';
        });
      });
      await navigateCase(page, id, { frame: true, query: '&verify=off' });
      await expect(page.locator('body')).toHaveAttribute('data-safe-ready', '1');
      await page.evaluate(() => document.fonts.ready);
      await page.evaluate(() => {
        for (const el of document.querySelectorAll('*')) for (const a of el.getAnimations()) {
          if (a.effect?.getComputedTiming().iterations === Infinity) a.cancel(); else a.finish();
        }
      });
      if (id === 'feedback-toast') await page.locator('[data-toast="text"]').click();
      const boxes: { id: string | null | undefined; left: number; top: number; right: number; bottom: number; interactive: boolean; hit: boolean; nav: boolean; art: number[] }[] = [];
      const measure = async (selector: string) => {
        for (const el of await page.locator(selector).all()) {
          if (!(await el.isVisible())) continue;
          // Scrollable screens may expose their controls in several rows; each must be reachable.
          await el.scrollIntoViewIfNeeded();
          boxes.push(await el.evaluate(el => {
            const r = el.getBoundingClientRect();
            return { id: el.id || el.getAttribute('aria-label') || el.textContent?.trim(),
              left: r.left, top: r.top, right: r.right, bottom: r.bottom, interactive: !el.matches('#help,.helppanel,:disabled,[aria-disabled="true"]'),
              hit: el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)),
              // A button of the home bar: where its icon and its name end.
              nav: !!el.closest('.home-nav'),
              art: [...el.querySelectorAll('.dock-icon, .nav-label')].map(part => part.getBoundingClientRect().bottom) };
          }));
        }
      };
      await measure(selectors);
      if (id === 'home-pad-navigation') {
        // #3315: the free area is kept once, by the bar's distance from the edge and its own padding together.
        const kept = await page.locator('.home-nav').evaluate(nav => {
          const k = Number.parseFloat(document.getElementById('menu')!.style.getPropertyValue('--home-k')) || Number.parseFloat(getComputedStyle(document.body).getPropertyValue('--ui-scale')) || 1;
          return innerHeight - nav.getBoundingClientRect().bottom + Number.parseFloat(getComputedStyle(nav).paddingBottom) * k;
        });
        expect.soft(kept, 'home bar keeps the free area once').toBeLessThanOrEqual(insets.bottom + 0.5);
        await page.locator('#settings-button').hover();
        await expect(page.locator('.icon-tooltip:not([hidden])')).toBeVisible();
        await measure('.icon-tooltip:not([hidden])');
      }
      if (id === 'settings-default') {
        await page.locator('#c-lang [role=combobox]').click();
        await measure('#c-lang [role=option]');
      }
      if (id === 'wardrobe-sheet') {
        await page.locator('#inv-rarity-help .helpbtn').click();
        await measure('#inv-rarity-help .helppanel:not([hidden])');
      }
      expect(boxes.length).toBeGreaterThan(0);
      await test.info().attach('safe-area-bounds', { body: JSON.stringify({ id, viewport, insets, boxes }), contentType: 'application/json' });
      // #3235: only the iPhone Duo has a right inset in an upright window. Its bar ends at 166 px; the wardrobe and the bottom rows of the home use the width below it.
      const fullWidthBelowBar = viewport.width < viewport.height && ['home-pad-navigation', 'wardrobe-sheet'].includes(id);
      for (const b of boxes) {
        expect.soft(b.left, `${b.id} left`).toBeGreaterThanOrEqual(insets.left);
        expect.soft(b.right, `${b.id} right`).toBeLessThanOrEqual(viewport.width - (fullWidthBelowBar && b.top >= 166 ? 0 : insets.right));
        expect.soft(b.top, `${b.id} top`).toBeGreaterThanOrEqual(insets.top);
        // #3315: a bar button may reach 12 px into the lower free area with the air under its name; icon and name may not.
        expect.soft(b.bottom, `${b.id} bottom`).toBeLessThanOrEqual(viewport.height - insets.bottom + (b.nav ? 12 : 0));
        if (b.nav) {
          expect.soft(b.art.length, `${b.id} has a name or an icon`).toBeGreaterThan(0);
          for (const bottom of b.art) expect.soft(bottom, `${b.id} icon and name`).toBeLessThanOrEqual(viewport.height - insets.bottom);
        }
        if (b.interactive) expect.soft(b.hit, `${b.id} receives a tap`).toBe(true);
      }
    });
  }
}

test('online lobby preserves the one-line room action with zero insets #1562', async ({ page }) => {
  const frame = await open(page, 'online-lobby', '1280x800');
  await frame.locator('#ol-create').evaluate(() => document.fonts.ready);
  const layout = await frame.locator('#ol-create').evaluate(button => {
    const range = document.createRange(); range.selectNodeContents(button);
    const label = range.getBoundingClientRect(), box = button.getBoundingClientRect();
    return { lines: label.height / parseFloat(getComputedStyle(button).lineHeight), width: box.width, height: box.height };
  });
  // The code card is the second tab (#3257).
  await frame.locator('#ol-tab-join').click();
  const code = await frame.locator('#ol-join-card').evaluate(card => ({ joinBottom: card.getBoundingClientRect().bottom, viewport: innerHeight }));
  await test.info().attach('online-room-layout', { body: JSON.stringify(layout), contentType: 'application/json' });
  expect(layout.lines, 'room action keeps its original single line').toBeLessThan(1.5);
  expect(code.joinBottom, 'code card remains in the viewport').toBeLessThanOrEqual(code.viewport);
});

test.describe('home bottom bar touch geometry', () => {
  test.use({ hasTouch: true });

  // #1560 / #1611: measured Duo viewports use native env() overrides; other sizes pin the existing bar geometry.
  for (const { name, width, height, inset, tuck, state, barHeight, sideHeight, goHeight, goWidth } of [
    { name: 'Duo browser landscape', width: 871, height: 553, inset: 34, tuck: 6, state: 'duo-browser-landscape', barHeight: 84, sideHeight: 48, goHeight: 48, goWidth: 106 },
    { name: 'Duo home landscape', width: 867, height: 669, inset: 34, tuck: 6, state: 'duo-home-landscape', barHeight: 84, sideHeight: 48, goHeight: 48, goWidth: 106 },
    { name: 'phone portrait', width: 390, height: 844, inset: 0, tuck: 0, state: 'profile-active', barHeight: 72, sideHeight: 58, goHeight: 58, goWidth: 98 },
    { name: 'phone landscape', width: 844, height: 390, inset: 0, tuck: 0, state: 'profile-active', barHeight: 56, sideHeight: 48, goHeight: 48, goWidth: 106 },
    { name: 'tablet portrait', width: 768, height: 1024, inset: 0, tuck: 0, state: 'profile-active', barHeight: 72, sideHeight: 58, goHeight: 58, goWidth: 98 },
    { name: 'desktop', width: 1280, height: 800, inset: 0, tuck: 0, state: 'profile-active', barHeight: 80, sideHeight: 66, goHeight: 70, goWidth: 138 },
  ]) {
    test(`home #1611: ${name} bar fits its buttons and normal spacing`, async ({ page, context }, info) => {
      await page.setViewportSize({ width, height });
      const cdp = await context.newCDPSession(page);
      await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 0, right: 0, bottom: inset, left: 0 } });
      await page.addInitScript(() => {
        const actions: string[] = [];
        Reflect.set(window, '__homeActions', actions);
        window.addEventListener('message', event => {
          if (event.data?.channel === 'wb-ui-library' && event.data.type === 'event') actions.push(event.data.event.name);
        });
      });
      await openVerifiedFrame(page, 'home-profile', state);
      await atRest(page);
      const facts = await page.locator('.home-nav').evaluate(nav => {
        const box = (el: Element) => { const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, height: r.height, left: r.left, right: r.right, width: r.width }; };
        // The signed-in Friends tile (#2326) stays in the bar, hidden for this guest.
        const buttons = [...nav.querySelectorAll('button:not([hidden])')].map(el => ({ id: el.id, ...box(el),
          hit: el.contains(document.elementFromPoint(el.getBoundingClientRect().left + el.getBoundingClientRect().width / 2, el.getBoundingClientRect().top + el.getBoundingClientRect().height / 2)),
          label: box(el.querySelector('.nav-label') ?? el.querySelector('span:last-child')!),
          icon: el.querySelector('.dock-icon') ? box(el.querySelector('.dock-icon')!) : null,
          labelFits: [...el.querySelectorAll<HTMLElement>('.nav-label')].every(label => label.scrollWidth <= label.clientWidth),
        }));
        const css = getComputedStyle(nav);
        return { k: Number.parseFloat(getComputedStyle(document.body).getPropertyValue('--ui-scale')) || 1, homeK: Number.parseFloat(document.getElementById('menu')!.style.getPropertyValue('--home-k')) || 0, viewport: [innerWidth, innerHeight], bar: box(nav), bottomInset: parseFloat(css.paddingBottom) * (Number.parseFloat(document.getElementById('menu')!.style.getPropertyValue('--home-k')) || Number.parseFloat(getComputedStyle(document.body).getPropertyValue('--ui-scale')) || 1), buttons,
          sideHeight: Math.max(...buttons.filter(b => b.id !== 'm-playbig').map(b => b.height)) };
      });
      console.log('HOME #1611', name, JSON.stringify(facts));
      await info.attach('duo-bar-metrics', { body: JSON.stringify(facts, null, 2), contentType: 'application/json' });
      await info.attach('home-preview', { body: await page.screenshot({ animations: 'disabled' }), contentType: 'image/png' });
      expect(facts.viewport).toEqual([width, height]);
      // A device inset is window pixels: the zoomed menu does not enlarge it (#2584); above factor 1 the computed padding x factor carries float noise.
      // #3315: the bar's padding is the inset less the tuck, the menu's own length times the factor.
      const kept = Math.max(0, inset - tuck * (facts.homeK || facts.k));
      if ((facts.homeK || facts.k) === 1) expect(facts.bottomInset).toBe(kept); else expect(facts.bottomInset).toBeCloseTo(kept, 3);
      // Measured at 1280x800 (k 1.2) and 867x669: bar, side and Play heights and the bottom distance are within 0.0125 px of the factor times the menu value.
      // The bottom bar belongs to the home block: it follows --home-k, the menu factor lowered to keep the wobble large (#2584).
      expectPx(height - facts.bar.bottom, width > 900 ? 24 : 0, facts.homeK || facts.k, 'bar distance from the bottom');
      expect(facts.buttons).toHaveLength(3);
      for (const b of facts.buttons) {
        expect(b.height, `${b.id} tap height`).toBeGreaterThanOrEqual(44);
        expect(b.width, `${b.id} tap width`).toBeGreaterThanOrEqual(44);
        expect(b.hit, `${b.id} receives a tap`).toBe(true);
        expect(b.labelFits, `${b.id} label is not truncated`).toBe(true);
        expect(b.top).toBeGreaterThanOrEqual(0);
        expect(b.bottom, `${b.id} reaches at most 12 px into the bottom inset`).toBeLessThanOrEqual(height - inset + Math.min(12, inset));
        expect(b.label.bottom, `${b.id} name clears bottom inset`).toBeLessThanOrEqual(height - inset);
        if (b.id !== 'm-playbig') expect(b.icon!.bottom, `${b.id} icon clears bottom inset`).toBeLessThanOrEqual(height - inset);
        expect(b.label.top, `${b.id} label top`).toBeGreaterThanOrEqual(b.top);
        expect(b.label.bottom, `${b.id} label bottom`).toBeLessThanOrEqual(b.bottom);
        expect(b.label.left).toBeGreaterThanOrEqual(b.left);
        expect(b.label.right).toBeLessThanOrEqual(b.right);
      }
      for (const id of ['m-inv1', 'm-quests', 'm-playbig']) await page.locator(`#${id}`).tap();
      await expect.poll(() => page.evaluate(() => Reflect.get(window, '__homeActions'))).toEqual(expect.arrayContaining([
        'inventory.open', 'quests.show', 'screens.modeSelect.render',
      ]));
      // Existing compact home spacing: 48px side targets + 8px frame/spacing + the reported inset, less the tuck on the Duo (#3315).
      // The bar sizes are the menu's own lengths times the factor (#2584).
      expectPx(facts.bar.height - inset, barHeight - inset, facts.homeK || facts.k, 'bar including the measured safe area');   // the device inset is window pixels and not scaled
      expectPx(facts.sideHeight, sideHeight, facts.homeK || facts.k, 'side button height');
      expectPx(facts.buttons.find(b => b.id === 'm-playbig')!.height, goHeight, facts.homeK || facts.k, 'Play button height');
      expectPx(facts.buttons.find(b => b.id === 'm-playbig')!.width, goWidth, facts.homeK || facts.k, 'Play button width');   // #3080
      if (inset) expect(facts.bar.height, 'compact content plus normal spacing and inset').toBeLessThanOrEqual((48 + 8) * (facts.homeK || facts.k) + inset);
    });
  }


  for (const [viewport, state] of [['871x553', 'duo-browser-landscape'], ['867x669', 'duo-home-landscape']]) {
    test(`home #1611: the measured ${viewport} viewport is selectable in the catalog`, async ({ page }) => {
      await navigateCase(page, 'home-profile', { query: `&viewport=${viewport}` });
      await expect(page.locator('#viewport')).toHaveValue(viewport);
      await expect(page.locator('#preview-state')).toHaveText('Rendered');
      await expect(page.locator('#expectations li[data-status="fail"]')).toHaveCount(0);
      await expect(page.locator('#states')).toContainText(state);
      const frame = page.frameLocator('iframe[title="Production UI preview"]');
      expect(await frame.locator('body').evaluate(() => [innerWidth, innerHeight])).toEqual(viewport.split('x').map(Number));
    });
  }
});

// #1739: phones in landscape keep the short-screen brand, also below 701 px width, so the stage above the row with the event and Again keeps room for the wobble.
for (const [width, height] of [[640, 360], [844, 390]]) {
  test(`home #1739: the brand leaves the wobble its stage at ${width}x${height}`, async ({ page }, info) => {
    await page.setViewportSize({ width, height });
    await openVerifiedFrame(page, 'home-profile', 'profile-active');
    await atRest(page);
    const facts = await page.evaluate(() => {
      const brand = document.querySelector('#m-brand .menu-brand')!, tagline = document.querySelector('#m-brand .menu-subtitle')!;
      const ink = document.createRange(); ink.selectNodeContents(tagline);
      const t = ink.getBoundingClientRect();
      return { viewport: [innerWidth, innerHeight], font: getComputedStyle(brand).fontSize, brandBottom: brand.getBoundingClientRect().bottom,
        tagline: { left: t.left, right: t.right, text: tagline.textContent }, quickTop: document.querySelector('#m-step1 .home-quick')!.getBoundingClientRect().top };
    });
    await info.attach('home-preview', { body: await page.screenshot({ animations: 'disabled' }), contentType: 'image/png' });
    expect(facts.viewport).toEqual([width, height]);
    expect(facts.font, 'the short-screen logo size').toBe('26px');
    expect(facts.tagline.text, 'the tagline is shown').not.toBe('');
    expect(facts.tagline.left).toBeGreaterThanOrEqual(0);
    expect(facts.tagline.right).toBeLessThanOrEqual(width);
    // Stage = 4 px below the brand to 8 px above the row with the event and Again, with an 80 px floor (src/app/menu-scene-layout.ts).
    expect(facts.quickTop - 8 - (facts.brandBottom + 4), 'stage height left by the brand').toBeGreaterThanOrEqual(80);
  });
}

for (const viewport of ['1280x800', '390x844', '844x390']) for (const daytime of ['noon', 'night'] as const) {
  test(`online-lobby board geometry ${viewport} ${daytime}`, async ({ page }) => {
    const [width, height] = viewport.split('x').map(Number);
    await page.setViewportSize({ width, height });
    await navigateCase(page, 'online-lobby', { frame: true, query: `&verify=off&daytime=${daytime}` });
    await expect(page.locator('#ol-create')).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await atRest(page.locator('#m-online'));
    const read = () => page.locator('#m-online').evaluate(root => {
      return { viewport: [innerWidth, innerHeight], codeHeight: root.querySelector('#ol-code')!.getBoundingClientRect().height, k: Number.parseFloat(getComputedStyle(document.body).getPropertyValue('--ui-scale')) || 1,
        setsOptions: root.querySelectorAll('#ol-sets .strip-opt').length,
        scroll: root.scrollHeight - root.clientHeight,
        overflow: document.body.scrollWidth > innerWidth };
    });
    const facts = await read();
    // One tab at a time (#3257): the code field is on the second.
    await page.locator('#ol-tab-join').click();
    const join = await read();
    console.log(`LOBBY-MEASURE ${viewport} ${daytime} ${JSON.stringify({ facts, join })}`);
    expect(facts.viewport).toEqual([width, height]);
    expect([facts.scroll, join.scroll], 'default room cards fit without scrolling').toEqual([0, 0]);
    expectPx(join.codeHeight, 40, join.k, 'room code height');   // the control height of the menu style (#3078)
    expect(facts.setsOptions).toBe(3);
    expect([facts.overflow, join.overflow]).toEqual([false, false]);
    await page.locator('#ol-tab-create').click();
    await expect(page.locator('#cardwrap #ol-back.pclose')).toBeVisible();
    await expect(page.locator('#m-title')).toHaveText('Online');
    await page.screenshot({ path: test.info().outputPath(`online-lobby-${viewport}-${daytime}-default.png`) });
    await page.locator('#ol-rules button').last().click();
    await expect(page.locator('#ol-custom [role=combobox]')).toHaveCount(12);
    await expect(page.locator('#ol-custom :is(.strip-opt, .swt)')).toHaveCount(8);
    await expect(page.locator('#ol-go > #reset-olcu-')).toBeVisible();
    await page.locator('#ol-tab-join').click();
    await page.locator('#ol-join').scrollIntoViewIfNeeded();
    await expect(page.locator('#ol-join')).toBeInViewport();
    await page.screenshot({ path: test.info().outputPath(`online-lobby-${viewport}-${daytime}-custom.png`) });
  });
}

// #3235: the front display of the iPhone Duo has its bar at the top right only; the bottom rows stand in the middle of the screen.
test('front display of the iPhone Duo: the bottom rows of the home screen are centred', async ({ page }) => {
  await page.setViewportSize({ width: 466, height: 678 });
  await (await page.context().newCDPSession(page)).send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 0, right: 84, bottom: 34, left: 0 } });
  await navigateCase(page, 'home-profile', { frame: true, query: 'verify=off' });
  await expect.poll(() => page.locator('#m-playbig').evaluate(el => { const r = el.getBoundingClientRect(); return Math.abs((r.left + r.right) / 2 - innerWidth / 2); })).toBeLessThanOrEqual(1);
});
