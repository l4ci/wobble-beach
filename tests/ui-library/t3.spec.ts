import { openCase } from './open-case';
import { menuScale } from './scale';
import { expect, test, type Page } from '@playwright/test';
import { NEWS, neighbours } from '../../src/data/news';
import { NEWS_POSTS } from '../news-posts';
import { HOME_NEWS_UNREAD } from '../../tools/ui-library/news-contract';
import { REGISTRY_CASES } from './t3-contract';
import { openVerifiedFrame } from './verified-frame';
import { LANGS, loadLang, setLang, t } from '../../src/i18n';
import { pickTab } from '../visual/wardrobe-tabs';
import { settleHome } from '../visual/menu-entry';

test('wardrobe thumbnails allow the grid to own touch scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await openCase(page, 'wardrobe-owned', { frame: true, query: '&verify=off' });
  const thumbnail = page.locator('.inv-main[data-part="cap"] canvas');
  await expect(thumbnail).toBeVisible();
  // The browser intersects touch-action from the hit target to its scroll owner.
  const actions = await thumbnail.evaluate(el => {
    const actions: string[] = [];
    for (let node: Element | null = el; node; node = node.parentElement) {
      actions.push(getComputedStyle(node).touchAction);
      if (node.id === 'inv-grid') break;
    }
    return actions;
  });
  expect(actions.every(action => ['auto', 'manipulation', 'pan-y'].includes(action)), JSON.stringify(actions)).toBe(true);
  await expect(page.locator('#c')).toHaveCSS('touch-action', 'none');
});
const preview = (page: Page) => page.frameLocator('iframe[title="Production UI preview"]');

const hideHelpSurfaces = [
  { id: 'profile-board', row: '#pf-board-visrow', below: '#m-profile > .actions', text: () => t('screens.profile.visibilityHint') },
  // The 30-day rule has its own tip in #lb-rulesrow (#1699), so a player without an entry reads it too.
  { id: 'leaderboard-hidden', row: '#lb-visrow', below: '#lb-back', text: () => t('screens.profile.visibilityHint') },
];
for (const surface of hideHelpSurfaces) for (const locale of LANGS) {
  test(`profile visibility help: ${surface.id} translates and floats (${locale})`, async ({ page }) => {
    await loadLang(locale); setLang(locale);
    // The leaderboard card fills its frame (#2313): a taller page keeps the frame's bottom rows inside the page viewport.
    await page.setViewportSize({ width: 1600, height: 1600 });
    const frame = await openCase(page, surface.id, { query: `&locale=${locale}&viewport=390x844&verify=off` });
    const row = frame.locator(surface.row), help = row.locator('.helpbtn'), panel = row.getByRole('tooltip', { includeHidden: true });
    await expect(help).toHaveCount(1);
    await expect(help).toHaveAccessibleName(t('screens.profile.visibility'));
    await expect(frame.locator('#pf-board-hintrow')).toHaveCount(0);
    await expect(panel).toBeHidden();
    expect(await row.evaluate(el => el.scrollWidth <= el.clientWidth), 'the label, help control and visibility chips fit the phone row').toBe(true);
    const before = { row: await row.boundingBox(), below: await frame.locator(surface.below).boundingBox() };
    await help.hover();
    await expect(panel).toBeVisible();
    await expect(panel).toHaveText(surface.text());
    await expect(help).toHaveAttribute('aria-describedby', await panel.getAttribute('id') as string);
    expect({ row: await row.boundingBox(), below: await frame.locator(surface.below).boundingBox() }).toEqual(before);
    await page.mouse.move(0, 0);
    await expect(panel).toBeHidden();
    await help.click();
    await page.mouse.move(0, 0);
    await expect(panel).toBeVisible();
    await help.click();
    await expect(panel).toBeHidden();
    await help.focus();
    await help.press('Enter');
    await expect(panel).toBeVisible();
    await help.press('Escape');
    await expect(panel).toBeHidden();
    await expect(help).toBeFocused();
    await help.press('Space');
    await expect(panel).toBeVisible();
    await row.locator('.rl').click();
    await expect(panel).toBeHidden();
    await expect(row.locator('.chip[aria-pressed="true"]')).toHaveText(t(surface.id === 'profile-board' ? 'screens.profile.visibilityPublic' : 'screens.profile.visibilityPrivate'));
  });
}

test.describe('profile visibility help on touch', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });
  for (const surface of hideHelpSurfaces) test(`profile visibility help: ${surface.id} opens and closes by tap`, async ({ page }) => {
    await openCase(page, surface.id, { frame: true, query: '&verify=off' });
    const row = page.locator(surface.row), help = row.locator('.helpbtn'), panel = row.getByRole('tooltip', { includeHidden: true });
    await help.tap();
    await expect(panel).toBeVisible();
    await help.tap();
    await expect(panel).toBeHidden();
    await help.tap();
    await row.locator('.rl').tap();
    await expect(panel).toBeHidden();
  });
});

test('registry selectors enumerate every live member', async ({ page }) => {
  const counts: Record<string, string> = {
    'registry-colors': '/src/data/colors.ts', 'registry-balls': '/src/data/balls.ts', 'registry-items': '/src/data/items.ts',
    'registry-career': '/src/data/career.ts', 'registry-sets': '/src/data/cosmetic-sets.ts', 'registry-countries': '/src/data/countries.ts', 'registry-achievements': '/src/data/achievements.ts', 'registry-devices': '/src/profile/input-selection.ts',
  };
  await openCase(page, 'registry-colors');
  // computed-producers + hair-tint:base + one state per live hair tint
  const hairTints = await page.evaluate(async path => Object.keys((await import(/* @vite-ignore */ path) as { HAIR_TINTS: object }).HAIR_TINTS).length, '/src/data/colors.ts');
  for (const id of REGISTRY_CASES) {
    await openCase(page, id);
    const live = await page.evaluate(async ([kind, path]) => {
      const mod = await import(/* @vite-ignore */ path) as Record<string, unknown>;
      const pick: Record<string, () => number> = {
        'registry-colors': () => (mod.COLOR_NAMES as string[]).length, 'registry-balls': () => (mod.BALL_IDS as string[]).length,
        'registry-career': () => (mod.CAREER_OPPONENTS as unknown[]).length,
        'registry-sets': () => (mod.COSMETIC_SETS as unknown[]).length,
        'registry-items': () => (mod.ITEMS as unknown[]).length, 'registry-countries': () => (mod.COUNTRY_CODES as unknown[]).length,
        'registry-achievements': () => (mod.ACH as unknown[]).length, 'registry-devices': () => (mod.INPUT_ORDER as unknown[]).length,
      };
      return pick[kind]();
    }, [id, counts[id]] as const);
    // Exact: live members plus only the explicitly named extra states, so an extra state can never mask a missing member.
    const extras = id === 'registry-items' ? 2 + hairTints : 0;
    await expect(page.locator('#variants li'), id).toHaveCount(live + extras);
    await expect(preview(page).locator('[data-registry-member]'), id).toHaveCount(live);
  }
});

test('home: guest locks the wardrobe and hides gold, a profile unlocks them; shop is absent, the event chip shows the event', async ({ page }) => {
  let frame = await openCase(page, 'home-guest');
  // #m-step1 is a zero-height container in production (its children are positioned), so Playwright reports it hidden.
  await expect(frame.locator('#m-step1')).not.toHaveAttribute('hidden');
  await expect(frame.locator('#m-playbig')).toBeVisible();
  await expect(frame.locator('#m-inv1')).toHaveAttribute('aria-disabled', 'true');
  await expect(frame.locator('#m-inv1')).toHaveClass(/\blocked\b/);
  await expect(frame.locator('#m-shop1')).toHaveCount(0);
  await expect(frame.locator('#m-gold')).toBeHidden();
  frame = await openCase(page, 'home-profile');
  await expect(frame.locator('#m-inv1')).toHaveAttribute('aria-disabled', 'false');
  await expect(frame.locator('#m-inv1')).toBeVisible();
  await expect(frame.locator('#m-shop1')).toHaveCount(0);   // removed from every home state
  await expect(frame.locator('#m-gold')).toBeVisible();
  await expect(frame.locator('.home-quick [data-quick]')).toHaveCount(2);   // Gegen Bot and Online; 2 players and the tournament stay behind Spielen (#1126)
  frame = await openCase(page, 'home-event');
  await expect(frame.locator('#m-event')).toBeVisible();
  await expect(frame.locator('#m-event-name')).not.toBeEmpty();
});

test('settings: the admin entry and the version number live in the settings (#1126)', async ({ page }) => {
  let frame = await openCase(page, 'settings-default');
  await expect(frame.locator('#settings-version')).toHaveText((await frame.locator('#version').textContent())!.trim());
  await expect(frame.locator('#settings-version')).not.toBeEmpty();
  await expect(frame.locator('#r-admin')).toBeHidden();
  frame = await openCase(page, 'settings-admin');
  await expect(frame.locator('#settings-admin')).toBeVisible();
  await frame.locator('#settings-admin').click();
  await expect(page.locator('#events')).toContainText('admin.open');
});

test('home: Purist hides inventory, replays and achievements docks and the account nudge', async ({ page }) => {
  const frame = await openCase(page, 'home-purist');
  for (const id of ['m-inv1', 'm-replays1', 'm-ach1']) await expect(frame.locator(`#${id}`), id).toBeHidden();
  await expect(frame.locator('#m-account-nudge')).toBeHidden();
  await expect(frame.locator('#m-playbig')).toBeVisible();
  await expect(frame.locator('#m-gold')).toBeHidden();
  await settleHome(frame);
  await frame.locator('#m-purist').click();
  await expect(page.locator('#events')).toContainText('settings.open');
});
test('home: the Purist Edition label stays away outside Purist and the gold chip shows', async ({ page }) => {
  const frame = await openCase(page, 'home-profile');
  await expect(frame.locator('#m-purist')).toBeHidden();
  await expect(frame.locator('#m-gold')).toBeVisible();
});
test('settings: Purist shows the Gimmicks switch off and disabled', async ({ page }) => {
  const frame = await openCase(page, 'settings-purist');
  const sw = frame.locator('#c-gimmicks button[role=switch]');
  await expect(sw).toBeDisabled();
  await expect(sw).toHaveAttribute('aria-checked', 'false');
});

test('home: account nudge shows and dismisses on a keystroke without leaving focus behind', async ({ page }) => {
  const frame = await openCase(page, 'home-account-signed-out', { query: '&verify=off' });
  await expect(frame.locator('#m-account-nudge')).toBeVisible();
  await expect(frame.locator('#m-profile1')).toHaveClass(/account-signed-out/);
  await frame.locator('#m-playbig').focus();
  await page.keyboard.press('x');
  await expect(frame.locator('#m-account-nudge')).toBeHidden();
  const signedIn = await openCase(page, 'home-account-signed-in');
  await expect(signedIn.locator('#m-profile1')).toHaveClass(/account-signed-in/);
  await expect(signedIn.locator('#m-account-nudge')).toBeHidden();
});

test('mode select: every tile is a native button and emits its mode; the Online card holds Quick-Match and Freund einladen', async ({ page }) => {
  const frame = await openCase(page, 'mode-select');
  for (const mode of ['bot', 'bots', '2p', 'tournament']) {
    await expect(frame.locator(`button.modebtn[data-mode="${mode}"]`)).toBeVisible();
  }
  for (const id of ['oc-quick', 'oc-friend']) await expect(frame.locator(`.online-card button#${id}`)).toBeVisible();
  await frame.locator('#oc-quick').click();
  await expect(page.locator('#events')).toContainText('online.quick');
  await frame.locator('button.modebtn[data-mode="bots"]').click();
  await expect(page.locator('#events')).toContainText('mode.pick: "bots"');
  const locked = await openCase(page, 'mode-select-two-player-locked');
  await expect(locked.locator('button.modebtn[data-mode="2p"]')).toHaveAttribute('aria-disabled', 'true');
});

// #1439 Q3 (maintainer): below 667 px height the play menu may scroll, so 320x568 left this no-scroll fit (tests/visual/mode-cards.spec.ts keeps it reachable by scroll).
for (const viewport of ['390x844', '375x667']) {
  test(`mode select #1096: default and locked cases fit portrait ${viewport}`, async ({ page }) => {
    for (const id of ['mode-select', 'mode-select-two-player-locked']) {
      const frame = await openCase(page, id, { query: `&viewport=${viewport}` });
      await expect(page.locator('#viewport')).toHaveValue(viewport);
      expect(await frame.locator('#m-sub').evaluate(el => [el.ownerDocument.defaultView!.innerWidth, el.ownerDocument.defaultView!.innerHeight])).toEqual(viewport.split('x').map(Number));
      await expect(page.locator('#expectations li[data-status="fail"]')).toHaveCount(0);
      expect(await modeFit(frame), id).toEqual({ count: id === 'mode-select' ? 9 : 8, scrolls: false, cut: false, usable: true });
    }
  });
}

/** Whether the play menu fits its frame: every tile, the banner and the card inside the list, and the list does not scroll. */
async function modeFit(frame: ReturnType<typeof preview>) {
  await frame.locator('.modebtn').first().evaluate(async el => {
    await el.ownerDocument.fonts.ready;
    for (const animation of el.ownerDocument.getAnimations()) {
      if (animation.effect?.getComputedTiming().endTime !== Infinity) animation.finish();
    }
  });
  return frame.locator('#m-sub .cards').evaluate(cards => {
    const area = cards.getBoundingClientRect();
    const tiles = [...cards.querySelectorAll('.modebtn:not([hidden]), #weekly-event-toggle, .online-card')].map(el => el.getBoundingClientRect());
    return { count: tiles.length, scrolls: cards.scrollHeight > cards.clientHeight + 1,
      usable: area.height > 0 && area.top >= 0 && area.bottom <= innerHeight + 1 && area.left >= 0 && area.right <= innerWidth + 1,
      cut: tiles.some(b => b.width === 0 || b.height === 0 || b.left < area.left || b.right > area.right || b.top < area.top - 1 || b.bottom > area.bottom + 1) };
  });
}

// #1439 review: 844x390 had 5 px to spare in one language; every language must fit there, with and without the event banner.
for (const locale of LANGS) {
  test(`mode select #1439: the play menu fits 844x390 without scrolling, with and without the banner (${locale})`, async ({ page }) => {
    for (const id of ['mode-select', 'mode-select-two-player-locked']) {
      const frame = await openCase(page, id, { query: `&locale=${locale}&viewport=844x390` });
      await expect(page.locator('#viewport')).toHaveValue('844x390');
      await expect(page.locator('#expectations li[data-status="fail"]')).toHaveCount(0);
      expect(await modeFit(frame), `${id} ${locale}`).toEqual({ count: id === 'mode-select' ? 9 : 8, scrolls: false, cut: false, usable: true });
    }
  });
}

/** Settle the catalog frame: fonts loaded, finite entrance animations finished. */
async function settleFrame(frame: ReturnType<typeof preview>) {
  await frame.locator('#m-sub').evaluate(async el => {
    await el.ownerDocument.fonts.ready;
    for (const animation of el.ownerDocument.getAnimations()) if (animation.effect?.getComputedTiming().endTime !== Infinity) animation.finish();
  });
}

for (const viewport of ['390x844', '1280x800']) {
  test(`mode select #1439: the event banner is 48 px high and opens the event popup at ${viewport}`, async ({ page }) => {
    const frame = await openCase(page, 'mode-select', { query: `&viewport=${viewport}` });
    await expect(page.locator('#expectations li[data-status="fail"]')).toHaveCount(0);
    await settleFrame(frame);
    const height = await frame.locator('#weekly-event-toggle').evaluate(el => el.getBoundingClientRect().height);
    const k = await menuScale(frame);   // the menu factor (#2584)
    expect(Math.abs(height - 48 * k), `banner height ${height}`).toBeLessThanOrEqual(1);
    await frame.locator('#weekly-event-toggle').click();
    await expect(frame.locator('#weekly-event-details')).toBeVisible();
  });
}

// #1439 review: the banner shows the short countdown, so its accessible name carries the event name and the full sentence.
for (const locale of LANGS) {
  test(`mode select #1439: the event banner's accessible name keeps the full countdown sentence (${locale})`, async ({ page }) => {
    const frame = await openCase(page, 'mode-select', { query: `&locale=${locale}&viewport=390x844` });
    await expect(page.locator('#expectations li[data-status="fail"]')).toHaveCount(0);
    const toggle = frame.locator('#weekly-event-toggle');
    const expected = await toggle.evaluate(async el => {
      const entryPath = '/src/ui/components/weekly-event-entry.ts', eventPath = '/packages/shared/src/weekly-event.ts';
      const [{ eventRemaining }, { weeklyEventAt }] = await Promise.all([import(entryPath), import(eventPath)]);
      const clock = Date.parse('2026-11-12T12:00:00Z');
      return `${el.querySelector('[data-event-name]')!.textContent}, ${eventRemaining(weeklyEventAt(clock).endsAt, clock)}`;
    });
    await expect(toggle).toHaveAccessibleName(expected);
  });
}

test('mode select #1439: at 844x390 Allein and Zu zweit stand side by side, banner and Online card take the full width; at 1280x800 one column of at most 640 px', async ({ page }) => {
  const layout = async (viewport: string) => {
    const frame = await openCase(page, 'mode-select', { query: `&viewport=${viewport}` });
    await settleFrame(frame);
    return frame.locator('#m-sub .cards').evaluate(cards => {
      const box = (sel: string) => cards.querySelector(sel)!.getBoundingClientRect();
      const [banner, solo, local, online] = ['.weekly-event', '#mg-solo', '#mg-local', '#mg-online'].map(box);
      return { banner, solo, local, online, card: box('.online-card') };
    });
  };
  const wide = await layout('844x390');
  expect(Math.abs(wide.solo.top - wide.local.top), 'Allein and Zu zweit share a row').toBeLessThanOrEqual(1);
  expect(wide.local.left).toBeGreaterThan(wide.solo.right);
  for (const full of [wide.banner, wide.online, wide.card]) {
    expect(Math.abs(full.left - wide.solo.left), 'starts with the row').toBeLessThanOrEqual(1);
    expect(Math.abs(full.right - wide.local.right), 'ends with the row').toBeLessThanOrEqual(1);
  }
  const desk = await layout('1280x800');
  const column = [desk.banner, desk.online, desk.solo, desk.local];
  for (let i = 1; i < column.length; i++) expect(column[i].top, 'one column').toBeGreaterThanOrEqual(column[i - 1].bottom);
  const k = await menuScale(preview(page));   // the menu factor (#2584) of the 1280x800 frame
  for (const b of column) { expect(b.width).toBeLessThanOrEqual(640 * k); expect(Math.abs(b.left - desk.solo.left)).toBeLessThanOrEqual(1); }
});

// #1439: no wrapped button or heading, and the banner keeps the longest event name and its countdown on one line, in every language.
for (const viewport of ['320x568', '390x844', '844x390']) for (const locale of LANGS) {
  test(`mode select #1439: nothing wraps and the longest event name fits at ${viewport} (${locale})`, async ({ page }) => {
    const frame = await openCase(page, 'mode-select-event-long-name', { query: `&locale=${locale}&viewport=${viewport}` });
    await expect(page.locator('#expectations li[data-status="fail"]')).toHaveCount(0);
    await settleFrame(frame);
    // Online tile captions may use two lines (#1888); online-tiles.spec.ts checks the full labels separately.
    // Invite a friend is a tile like Quick-Match and Ranked (#2588): its caption may use two lines too.
    const portrait = viewport !== '844x390';
    const forms3 = await frame.locator('#m-sub').evaluate(async () => {
      const entryPath = '/src/ui/components/weekly-event-entry.ts';
      const { eventRemainingShort } = await import(entryPath);
      return [(6 * 24 + 23) * 3600000 + 59 * 60000, (23 * 60 + 59) * 60000, 59 * 60000].map(left => eventRemainingShort(left, 0) as string);
    });
    const facts = await frame.locator('#m-sub').evaluate((root, [portrait, forms3]) => {
      /** Line boxes of an element's text: one entry per distinct line, read from the text nodes only (the icons do not count). */
      const lines = (el: Element) => {
        const tops = new Set<number>();
        const walk = el.ownerDocument.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        for (let n = walk.nextNode(); n; n = walk.nextNode()) {
          if (!n.textContent!.trim()) continue;
          const range = el.ownerDocument.createRange(); range.selectNodeContents(n);
          for (const r of range.getClientRects()) if (r.width > 0) tops.add(Math.round(r.top + r.height / 2));
        }
        return [...tops].sort((a, b) => a - b).filter((y, i, all) => i === 0 || y - all[i - 1] > 4).length;
      };
      // The career card (#1818) shows two lines by design, its title over the next opponent: each of them stays on one line.
      const shown = [...root.querySelectorAll<HTMLElement>('button:not(#mode-career,#oc-quick,#oc-ranked,#oc-friend), h2, #mode-career > :is(.mode-name, .mode-sub)')].filter(el => el.getClientRects().length && !el.closest('[hidden], #weekly-event-details') && !(portrait && el.closest('.oc-acts')));
      const toggle = root.querySelector('#weekly-event-toggle')!, name = toggle.querySelector('[data-event-name]')!, count = toggle.querySelector<HTMLElement>('[data-event-countdown]')!;
      const t = toggle.getBoundingClientRect(), n = name.getBoundingClientRect(), c = count.getBoundingClientRect();
      // The case shows the widest of the three short forms (6 days, 23 h, 59 min); measure each in place to check that.
      const shownForm = count.textContent!;
      const forms = forms3.map(text => { count.textContent = text; return { text, width: count.getBoundingClientRect().width }; });
      count.textContent = shownForm;
      const style = getComputedStyle(toggle);
      const contentRight = t.right - Number.parseFloat(style.paddingRight) - Number.parseFloat(style.borderRightWidth);
      const slack = contentRight - c.right;
      // #1663: a name longer than any in the schedule (or a wider fallback font) gives way; the text never runs into the padding.
      const shownName = name.textContent!;
      name.textContent = `${shownName} ${shownName}`;
      const ln = name.getBoundingClientRect(), lc = count.getBoundingClientRect();
      const longerName = { inside: ln.right <= lc.left + 0.5 && lc.right <= contentRight + 0.5, countdownWhole: count.scrollWidth <= count.clientWidth + 1 };
      name.textContent = shownName;
      return {
        longerName,
        widest: forms.every(f => f.width <= c.width + 0.5),
        report: `${shownForm} ${c.width.toFixed(1)} px, slack ${slack.toFixed(1)} px; ${forms.map(f => `${f.text} ${f.width.toFixed(1)}`).join(', ')}`,
        wrapped: shown.filter(el => lines(el) > 1).map(el => el.id || el.dataset.mode || el.className || el.textContent),
        oneLine: n.top < c.bottom && c.top < n.bottom,
        nameInside: n.left >= t.left && n.right <= t.right - 8,
        countdownWhole: count.scrollWidth <= count.clientWidth + 1 && slack >= 0,
      };
    }, [portrait, forms3] as const);
    const { report, ...rest } = facts;
    test.info().annotations.push({ type: 'countdown', description: `${viewport} ${locale}: ${report}` });
    console.log(`COUNTDOWN ${viewport} ${locale}: ${report}`);
    expect(rest).toEqual({ longerName: { inside: true, countdownWhole: true }, widest: true, wrapped: [], oneLine: true, nameInside: true, countdownWhole: true });
  });
}

for (const viewport of ['844x390', '740x360', '640x360']) {
  test(`home #1096: empty and full histories retain compact entries at ${viewport}`, async ({ page }) => {
    for (const id of ['home-history-empty', 'home-history-full']) {
      const frame = await openCase(page, id, { query: `&viewport=${viewport}` });
      await expect(page.locator('#viewport')).toHaveValue(viewport);
      expect(await frame.locator('#m-step1').evaluate(el => [el.ownerDocument.defaultView!.innerWidth, el.ownerDocument.defaultView!.innerHeight])).toEqual(viewport.split('x').map(Number));
      await expect(page.locator('#expectations li[data-status="fail"]')).toHaveCount(0);
      await frame.locator('#m-step1').evaluate(async el => {
        await el.ownerDocument.fonts.ready;
        for (const animation of el.ownerDocument.getAnimations()) {
          if (animation.effect?.getComputedTiming().endTime !== Infinity) animation.finish();
        }
      });
      await expect(frame.locator('.home-quick button')).toHaveCount(3);
      for (const selector of ['#m-inv1', '#m-quests', '#m-ach1']) {
        await expect(frame.locator(selector)).toHaveCSS('height', '48px');
      }
      await expect(frame.locator('#m-playbig')).toHaveCSS('height', '62px');
      for (const button of await frame.locator('.home-quick button').all()) {
        const height = await button.evaluate(el => el.getBoundingClientRect().height);
        expect(height).toBeGreaterThanOrEqual(32);
        expect(height).toBeLessThan(40);
      }
    }
  });
}

test('setup: a valid native input choice is accepted, a conflicting one is rejected inline', async ({ page }) => {
  let frame = await openCase(page, 'setup-local-two');
  await expect(frame.locator('#m-input-conflict')).toBeHidden();
  await expect(frame.locator('#m-play')).toBeEnabled();
  frame = await openCase(page, 'setup-local-two-conflict');
  await expect(frame.locator('#m-input-conflict')).toBeVisible();
  await expect(frame.locator('#m-input-conflict')).not.toHaveText('');
  await expect(frame.locator('#m-play')).toBeDisabled();
  await expect(frame.locator('#m-slots')).toHaveAttribute('aria-describedby', 'm-input-conflict');
  // A native click on a disabled button must not reach the production handler.
  await frame.locator('#m-play').evaluate((button: HTMLButtonElement) => button.click());
  // Mount-time ports (coop.apply) may already be listed; only the start action must be absent.
  await expect(page.locator('#events li', { hasText: 'match.start' })).toHaveCount(0);
  frame = await openCase(page, 'setup-bot', { query: '&verify=off' });
  // #1441: the setup is a card with the VS bar on top, Play in the footer and the X as its back button.
  await expect(frame.locator('#m-step2.cv > #m-vs.vsbar')).toBeVisible();
  await expect(frame.locator('#m-step2 > .actions #m-play')).toBeVisible();
  await expect(frame.locator('#m-step2 > #m-back.pclose')).toBeVisible();
  await frame.locator('#m-play').click();
  await expect(page.locator('#events')).toContainText('match.start');
});

test('setup: tournament long names stay inside a narrow viewport', async ({ page }) => {
  const frame = await openCase(page, 'tournament-setup', { query: '&viewport=390x844' });
  await expect(frame.locator('#m-tour')).toBeVisible();
  await expect(frame.locator('#m-tour > .actions #t-start')).toBeVisible();
  const overflow = await frame.locator('html').evaluate(node => node.scrollWidth - node.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test('profile: leaderboard group shows the picker and the visibility choice, emits board events, and is absent signed out', async ({ page }) => {
  await loadLang('de'); setLang('de');   // the case runs in German; an earlier test of this worker may have left another language
  let frame = await openCase(page, 'profile-board');   // verification on: board-visible and board-picker are checked against the DOM
  await expect(frame.locator('#pf-board-profile option')).toHaveCount(2);
  const chip = (name: string) => frame.locator('#pf-board-vis').getByRole('button', { name });
  await expect(chip(t('screens.profile.visibilityPublic'))).toHaveAttribute('aria-pressed', 'true');
  await chip(t('screens.profile.visibilityPublic')).click();
  await expect(page.locator('#events')).not.toContainText('board.setVisibility');
  await chip(t('screens.profile.visibilityPrivate')).click();
  await expect(page.locator('#events')).toContainText('board.setVisibility');
  await expect(page.locator('#events')).toContainText('private');
  await frame.locator('#pf-board-profile').selectOption('p-bo');
  await expect(page.locator('#events')).toContainText('board.choose');
  frame = await openCase(page, 'profile-board-signed-out');
  await expect(frame.locator('#pf-board-visrow')).toBeHidden();
});

test('profile: Profil and Konto tabs, no stats button, purist; delete confirmation arms, cancels and releases', async ({ page }) => {
  let frame = await openCase(page, 'profile-tabs', { query: '&verify=off' });
  await expect(frame.locator('#pf-tabs')).toBeVisible();
  await expect(frame.locator('.sect[data-sec="settings"]')).toBeVisible();
  await expect(frame.locator('.sect[data-sec="account"]')).toBeHidden();
  await frame.locator('#pf-tab-account').click();
  await expect(frame.locator('.sect[data-sec="account"]')).toBeVisible();
  await expect(frame.locator('.sect[data-sec="settings"]')).toBeHidden();
  await expect(frame.locator('#pf-delgrp')).toBeHidden();
  await frame.locator('#pf-tab-settings').click();
  await expect(frame.locator('#pf-delgrp')).toBeVisible();
  await expect(frame.locator('#pf-stats-open')).toHaveCount(0);
  frame = await openCase(page, 'profile-settings');
  await expect(frame.locator('.sect[data-sec="settings"]')).toBeVisible();
  await expect(frame.locator('#pf-name')).toBeVisible();
  await expect(frame.locator('#pf-tabs')).toBeHidden();
  await expect(frame.locator('#pf-delgrp')).toBeVisible();
  frame = await openCase(page, 'profile-purist');
  await expect(frame.locator('#pf-head')).toBeHidden();
  await expect(frame.locator('#pf-stats-open')).toHaveCount(0);
  frame = await openCase(page, 'profile-delete-confirm', { query: '&verify=off' });
  await frame.locator('#pf-del').click();
  await expect(frame.locator('#pf-del-box')).toBeVisible();
  await expect(frame.locator('#pf-del-go')).toBeDisabled();
  await frame.locator('#pf-del-cancel').click();
  await expect(frame.locator('#pf-del')).toBeVisible();
  await expect(frame.locator('#pf-del-box')).toBeHidden();
  await expect(page.locator('#events li')).toHaveCount(0);
  await frame.locator('#pf-del').click();
  await expect(frame.locator('#pf-del-go')).toBeEnabled({ timeout: 7000 });
  await frame.locator('#pf-del-go').click();
  await expect(page.locator('#events')).toContainText('profile.deleteActive');
});

test('onboarding: draft fields, random name and localized selects', async ({ page }) => {
  const frame = await openCase(page, 'onboarding', { query: '&verify=off' });
  await expect(frame.locator('#m-onboard')).toBeVisible();
  await expect(frame.locator('#ob-explanation')).toContainText('Beachvolleyball');
  // The card logo is the only one: no home brand, version or tagline behind the start card (#2166).
  await expect(frame.locator('#ob-start .ob-brand .logo')).toBeVisible();
  await expect(frame.locator('#m-brand')).toHaveJSProperty('hidden', true);
  await frame.locator('#ob-lang').selectOption('en');
  await expect(frame.locator('#ob-explanation')).toContainText('Beach volleyball');
  await expect(frame.locator('#ob-new')).toHaveText('Play now');
  await frame.locator('#ob-new').click();
  await expect(frame.locator('#ob-lang')).toHaveValue('en');
  await expect(frame.locator('#ob-name')).toBeVisible();
  await expect(frame.locator('#ob-country')).toBeVisible();
  await expect(frame.locator('#ob-lang')).toBeVisible();
  await expect(frame.locator('#ob-go.primary')).toBeVisible();
  await frame.locator('#ob-name').fill('');
  await frame.locator('#ob-rnd').click();
  await expect(frame.locator('#ob-name')).not.toHaveValue('');
});

test('wardrobe: close X, equip, locked preview with buy bar, focus return and cancel', async ({ page }) => {
  let frame = await openCase(page, 'wardrobe-owned', { query: '&verify=off' });
  // #1122: the back action is the card's close X (first in the card, outside any footer row).
  await expect(frame.locator('#m-inventory > #inv-back.pclose')).toHaveCount(1);
  await expect(frame.locator('#m-inventory .actions')).toHaveCount(0);
  await expect(frame.locator('#inv-grid .inv-tile.on').first()).toBeVisible();
  // PR484: a re-render keeps the grid scroll position (only meaningful when the grid actually scrolls).
  await frame.locator('#inv-grid').evaluate(grid => { grid.scrollTop = 60; });
  const equipTile = frame.locator('#inv-grid .inv-tile:not(.on):not(.locked) .inv-main[data-part]').first();
  // Native click scrolling happens before the render handler; measure its settled starting position.
  await equipTile.scrollIntoViewIfNeeded();
  const scrolled = await frame.locator('#inv-grid').evaluate(grid => grid.scrollTop);
  await equipTile.click();
  if (scrolled > 0) expect(await frame.locator('#inv-grid').evaluate(grid => grid.scrollTop)).toBe(scrolled);
  // #1237: selecting an owned item only previews it; the footer Equip button wears it.
  await expect(page.locator('#events')).toContainText('profile.preview');
  await expect(page.locator('#events')).not.toContainText('profile.equip');
  await frame.locator('#inv-buy:not(:disabled)').click();
  await expect(page.locator('#events')).toContainText('profile.equip');
  frame = await openCase(page, 'wardrobe-preview-purchase', { query: '&verify=off' });
  const lockedTile = frame.locator('#inv-grid .inv-tile:has(.inv-lock) .inv-main').first();
  await lockedTile.click();
  await expect(frame.locator('#inv-buybar')).toBeVisible();
  await expect(page.locator('#events')).toContainText('profile.preview');
  await frame.locator('#inv-no').click();
  // Since #671 the bar stays open (without Cancel) while the part's variant bar is open, so the cancelled preview is read from the Cancel button.
  await expect(frame.locator('#inv-no')).toBeHidden();
  await expect(page.locator('#events')).toContainText('profile.clearPreview');
  // PR484: focus returns to the tile that opened the preview.
  await expect(lockedTile).toBeFocused();
  await lockedTile.click();
  await frame.locator('#inv-buy').click();
  await expect(page.locator('#events')).toContainText(/profile\.(buy|equip)/);
});

test('wardrobe showcase New coexists with Seasons, Sets, Ball and Wobble', async ({ page }) => {
  const frame = await openCase(page, 'wardrobe-seasonal');
  await frame.locator('#inv-cats [data-chip="featured"]').click();
  await expect(frame.locator('#m-inventory')).toBeVisible();
  await expect(frame.locator('#inv-cats [data-chip="featured"]')).toHaveAttribute('aria-selected', 'true');
  await expect(frame.locator('#inv-cats [data-chip="sets"]')).toHaveCount(1);
  await expect(frame.locator('#inv-cats [data-chip="seasons"]')).toHaveCount(1);
  await expect(frame.locator('#inv-cats [data-chip="wobble"]')).toHaveCount(1);
  await frame.locator('#inv-cats [data-chip="wobble"]').click();
  await expect(frame.locator('#inv-subcats [data-chip="color"]')).toHaveCount(1);
});

test('credits: shared title, native anchors and branded background', async ({ page }) => {
  const frame = await openCase(page, 'credits');
  await expect(frame.locator('#m-credits a[href]').first()).toBeVisible();
  // Every outside link has the Homage look (#2405): a link icon after the bold name, named after its target.
  for (const [href, label] of [['https://dos.zone/arcade-volleyball-1987/', /Arcade Volleyball/], ['https://blobbyvolley.de/', /Blobby Volley 2/],
    ['https://volkerotto.net', /volkerotto\.net/], ['https://github.com/l4ci/rota', /rota.*GitHub|GitHub.*rota/],
    ['https://pixabay.com/users/velariomusic-54515099/', /Marco Conti/], ['https://pixabay.com/music/', /pixabay\.com/],
    ['https://commons.wikimedia.org/wiki/File:WWS_FootballAustriavs.Sweden.ogg', /Wikimedia Commons/], ['https://creativecommons.org/licenses/by/4.0/', /Creative Commons/]] as const) {
    const link = frame.locator(`#m-credits a.link-icon[href="${href}"]`);
    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute('target', '_blank');
    await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    await expect(link).toHaveAccessibleName(label);
    await expect(link.locator('svg')).toHaveAttribute('aria-hidden', 'true');
  }
  await expect(frame.locator('#m-credits a[href]:not(.link-icon)')).toHaveCount(0);
  await expect(frame.locator('#m-credits b + a.link-icon')).toHaveCount(8);
  await expect(frame.locator('#m-brand')).toHaveJSProperty('hidden', false);
  await expect(frame.locator('#m-brand')).toHaveJSProperty('inert', true);
  // The version is back above the logo (#1232) and stays in the settings (asserted in the settings test above).
  await expect(frame.locator('#m-brand .menu-brand > .menu-version + .logo')).toHaveCount(1);
  await expect(frame.locator('#m-brand .menu-version')).toHaveText((await frame.locator('#version').textContent())!.trim());
  await expect(frame.locator('#version')).toBeHidden();
  await expect(frame.locator('#m-title')).not.toHaveText('');
});

test('stats: the home entry shows achievements only, Purist drops the achievements tab, Close reports its opener', async ({ page }) => {
  let frame = await openCase(page, 'stats-achievements', { query: '&verify=off' });
  await expect(frame.locator('.sect[data-sec="ach"]')).toBeVisible();
  await expect(frame.locator('.sect[data-sec="stats"]')).toBeHidden();
  // #2325 T4: the statistics open from the own card; the tab switch over the pause list is the case's tab-switch state.
  await expect(frame.locator('#st-tabs')).toBeHidden();
  await frame.locator('#st-back').click();
  await expect(page.locator('#events')).toContainText('stats.back');
  frame = await openCase(page, 'stats-purist', { query: '&verify=off' });
  await expect(frame.locator('#st-tab-ach')).toBeHidden();
  await expect(frame.locator('#pf-stats')).toBeVisible();
});

for (const viewport of ['390x844', '844x390', '1280x800']) {
  test(`achievement rows keep icon, text and mark apart, also with long text, at ${viewport} (#1143)`, async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1600 });
    const frame = await openCase(page, 'stats-achievement-rows', { query: `&viewport=${viewport}&verify=off` });
    await expect(frame.locator('#pf-ach .achr').first()).toBeVisible();
    // A long unbroken title and name must wrap inside the text column, never push the mark out of the row.
    await frame.locator('#pf-ach .achr:not(.locked) .ach-txt b').first().evaluate(el => { el.prepend('Unaufhaltsamerwahnsinnigerlangertitel'.repeat(3)); });
    await frame.locator('#pf-ach .achr:not(.locked) .ach-txt small').first().evaluate(el => { el.textContent = 'Siegesserienmeisterschaftsnamemitsehrvielenbuchstaben '.repeat(3); });
    const bad = await frame.locator('#pf-ach .achr').evaluateAll(rows => rows.flatMap(row => {
      const r = row.getBoundingClientRect(), box = (sel: string) => row.querySelector(sel)!.getBoundingClientRect();
      const ico = box('.aic'), txt = box('.ach-txt'), mark = box('.mark');
      const id = (row as HTMLElement).dataset.ach;
      const issues: string[] = [];
      if (ico.right > txt.left + 0.5) issues.push(`${id}: icon overlaps text`);
      if (txt.right > mark.left + 0.5) issues.push(`${id}: text overlaps mark`);
      if ((row.querySelector('.ach-txt') as HTMLElement).scrollWidth > Math.ceil(txt.width)) issues.push(`${id}: text overflows its column`);
      if (mark.right > r.right || txt.bottom > r.bottom + 0.5) issues.push(`${id}: content leaves the row`);
      return issues;
    }));
    expect(bad).toEqual([]);
  });
}

test('wardrobe: the colour category shows five free colours, the Zufall tile and a lock on every other tile', async ({ page }) => {
  const frame = await openCase(page, 'wardrobe-colors', { query: '&verify=off' });
  await expect(frame.locator('#inv-grid .inv-tile:not(.locked)')).toHaveCount(6);   // Zufall + five free colours
  await expect(frame.locator('#inv-grid .inv-tile.locked .inv-lock')).toHaveCount(36);   // seasonal colours (Schneemann, seasonal pattern skins) are hidden until owned (#1236)
});

test('danger link: the box expands, arms the final button and collapses on cancel', async ({ page }) => {
  const frame = await openCase(page, 'feedback-danger-link', { query: '&verify=off&view=whole' });
  await expect(frame.locator('#fb-danger-box')).toBeHidden();
  await frame.locator('#fb-danger').click();
  await expect(frame.locator('#fb-danger-box')).toBeVisible();
  await expect(frame.locator('#fb-danger-go')).toBeDisabled();
  await frame.locator('#fb-danger-cancel').click();
  await expect(frame.locator('#fb-danger')).toBeVisible();
  await frame.locator('#fb-danger').click();
  await expect(frame.locator('#fb-danger-go')).toBeEnabled({ timeout: 7000 });
  await frame.locator('#fb-danger-go').click();
  await expect(page.locator('#events')).toContainText('confirm.go');
});

test('news: the round icon with the unread badge shows on every size, the desktop panel is gone (#1126)', async ({ page }) => {
  let frame = await openCase(page, 'home-news', { query: '&verify=off' });
  await expect(frame.locator('#m-news-panel')).toHaveCount(0);
  await expect(frame.locator('#m-news-icon')).toBeVisible();
  await expect(frame.locator('#m-news-badge')).toHaveText(HOME_NEWS_UNREAD);
  frame = await openCase(page, 'home-news', { query: '&viewport=390x844&verify=off' });
  await expect(frame.locator('#m-news-icon')).toBeVisible();
  await expect(frame.locator('#m-news-badge')).toHaveText(HOME_NEWS_UNREAD);
});

test('news: overlay shows the entry, the oldest post has Older disabled and the X returns', async ({ page }) => {
  const frame = await openCase(page, 'news', { query: '&verify=off' });
  await expect(frame.locator('#m-news-headline')).not.toBeEmpty();
  await expect(frame.locator('#m-news-prev')).toBeDisabled();
  await expect(frame.locator('#m-news-next')).toBeEnabled();   // the newer real post exists
  await expect(frame.locator('#m-news-back')).toBeVisible();
  await expect(frame.locator('#m-news .actions button')).toHaveCount(2);   // no Close button in the footer
  // The Older/Newer arrows are the mockup SVGs: 14px, 2.8px round stroke, 6px gap to the label.
  for (const id of ['m-news-prev', 'm-news-next']) {
    const arrow = frame.locator(`#${id} svg.news-arrow`);
    // Inside the zoomed menu (#2584) a computed length is the layout rounding of length x zoom / zoom: within a hundredth of the CSS value.
    const px = (loc: typeof arrow, prop: string) => loc.evaluate((el, p) => Number.parseFloat(getComputedStyle(el).getPropertyValue(p)), prop);
    expect(await px(arrow, 'width')).toBeCloseTo(14, 1);
    expect(await px(arrow, 'height')).toBeCloseTo(14, 1);
    expect(await px(arrow, 'stroke-width')).toBeCloseTo(2.8, 1);
    await expect(arrow).toHaveCSS('stroke-linecap', 'round');
    await expect(arrow).toHaveCSS('stroke-linejoin', 'round');
    expect(await px(frame.locator(`#${id}`), 'column-gap')).toBeCloseTo(6, 1);
  }
});

test('news: the newest post has Newer disabled and Older enabled', async ({ page }) => {
  const frame = await openCase(page, 'news-newest', { query: '&verify=off' });
  await expect(frame.locator('#m-news-next')).toBeDisabled();
  await expect(frame.locator('#m-news-prev')).toBeEnabled();
});

for (const locale of ['de', 'en'] as const) {
  test(`news: the gold announcement shows its approved copy and guest paragraph in ${locale} (#1202)`, async ({ page }) => {
    const gold = NEWS_POSTS.find(e => e.id === 'gold-moves-to-server')!;
    const frame = await openCase(page, 'news-newest', { query: `&locale=${locale}&verify=off` });
    // The gold post is no longer the newest: step Older from the newest post until it shows.
    for (let post = neighbours(NEWS, gold.id).next; post; post = neighbours(NEWS, post.id).next) await frame.locator('#m-news-prev').click();
    await expect(frame.locator('#m-news-headline')).toHaveText(gold[locale].headline);
    await expect(frame.locator('#m-news-date')).toHaveAttribute('datetime', gold.date);
    const paragraphs = frame.locator('#m-news-body p');
    await expect(paragraphs).toHaveCount(2);
    for (const [i, paragraph] of gold[locale].body.split('\n\n').entries()) {
      await expect(paragraphs.nth(i)).toHaveText(paragraph);
    }
    await expect(paragraphs.nth(1)).toContainText(locale === 'de' ? 'Wer als Gast spielt:' : 'If you play as a guest:');
  });
}

test('news: long and short posts show the same board height; the long one scrolls inside it', async ({ page }) => {
  const heights: number[] = [];
  for (const id of ['news-long', 'news-short', 'news-steps']) {
    const frame = await openCase(page, id, { query: '&verify=off' });
    await frame.locator('#m-news').waitFor();
    await frame.locator('#cardwrap').evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)));   // no size read during the open animation
    heights.push(await frame.locator('#cardwrap').evaluate(el => el.getBoundingClientRect().height));
    if (id === 'news-long') expect(await frame.locator('#m-news').evaluate(el => el.scrollHeight > el.clientHeight)).toBe(true);
  }
  expect(new Set(heights).size, `board heights ${heights.join(', ')}`).toBe(1);
});

test('news: footer keeps the Newer label on desktop and shrinks to a named 32 px arrow on a phone (#1053)', async ({ page }) => {
  let frame = await openCase(page, 'news', { query: '&locale=en&verify=off' });
  await expect(frame.locator('#m-news-pos')).toHaveCount(0);
  await expect(frame.locator('#m-news-next .news-label')).toBeVisible();
  await expect(frame.locator('#m-news-next')).toHaveAccessibleName('Newer');
  frame = await openCase(page, 'news', { query: '&viewport=390x844&locale=en&verify=off' });
  await expect(frame.locator('#m-news-next .news-label')).toBeHidden();
  await expect(frame.locator('#m-news-next')).toHaveAccessibleName('Newer');
  const next = await frame.locator('#m-news-next').boundingBox();
  expect(next!.width).toBeGreaterThanOrEqual(32); expect(next!.height).toBe(32);
  await expect(frame.locator('#m-news-back')).toBeVisible();   // the close X sits at the panel corner, not in the row
});

test('news: news-steps case shows Older and Newer in one row, Close at the corner, at desktop and phone width (#1053)', async ({ page }) => {
  for (const viewport of ['', '&viewport=390x844']) {
    const frame = await openCase(page, 'news-steps', { query: `${viewport}&locale=en&verify=off` });
    await expect(frame.locator('#m-news-prev')).toBeVisible();
    await expect(frame.locator('#m-news-next')).toBeVisible();
    const [p, n] = await Promise.all(['#m-news-prev', '#m-news-next'].map(s => frame.locator(s).boundingBox()));
    expect(Math.abs(p!.y - n!.y)).toBeLessThan(2);
    await expect(frame.locator('#m-news-back')).toBeVisible();
  }
});

for (const viewport of ['390x844', '768x1024', '1280x800']) {
  test(`wardrobe variant target corners activate at ${viewport}`, async ({ page }) => {
    // Fit the portrait iframe in the host viewport for native corner clicks.
    await page.setViewportSize({ width: 1600, height: 1600 });
    const frame = await openCase(page, 'wardrobe-variant-bar', { query: `&viewport=${viewport}&verify=off` });
    await pickTab(frame, 'head-top');
    await frame.locator('.inv-main[data-part="cap"]').click();
    const target = frame.locator('#inv-vbar .inv-sw:not(.on):not(.dim)').first();
    const id = await target.getAttribute('data-id');
    const hit = await target.evaluate(el => {
      const r = el.getBoundingClientRect();
      return document.elementFromPoint(r.x + 1, r.y + 1)?.closest('.inv-sw')?.getAttribute('data-id') ?? null;
    });
    expect(hit).toBe(id);
    await target.click({ position: { x: 1, y: 1 } });
    await expect(page.locator('#events')).toContainText(`profile.preview: ["${id}"]`);
  });

  test(`wardrobe sizing: item and colour tile grids at ${viewport}`, async ({ page }) => {
    const sides: number[] = [];
    for (const id of ['wardrobe-owned', 'wardrobe-colors']) {
      const frame = await openCase(page, id, { query: `&viewport=${viewport}&verify=off` });
      await expect(frame.locator('#inv-grid')).toBeVisible();
      expect(await frame.locator('html').evaluate(() => `${innerWidth}x${innerHeight}`)).toBe(viewport);
      sides.push(await frame.locator(id === 'wardrobe-owned' ? '#inv-grid canvas' : '#inv-grid .inv-color').first().evaluate(node => node.getBoundingClientRect().width));
    }
    // Phones keep the 64px previews. A roomy drawer gives the head-top items and the 31 colours one shared, larger size (#2295):
    // the item count changes only the scroll length. Short against long categories on large desktops: tests/visual/wardrobe-sizing.spec.ts.
    if (viewport === '390x844') expect(sides).toEqual([64, 64]);
    else {
      expect(sides[0]).toBeGreaterThan(64);
      expect(sides[1]).toBe(sides[0]);
    }
  });
}

for (const viewport of [{ width: 1280, height: 800 }, { width: 393, height: 851 }]) {
  test(`onboarding inner views use their own h1 and a 16px body at ${viewport.width}px (#933)`, async ({ page }) => {
    await page.setViewportSize(viewport);
    // Open the canonical composition directly so the viewport belongs to the screen, not catalog chrome.
    await openCase(page, 'onboarding', { frame: true, query: '&verify=off' });
    await expect(page.locator('#ob-new')).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await page.addStyleTag({ content: '*, *::before, *::after { animation: none !important; transition: none !important; }' });
    // Pinned literals: the onboarding body is 16px with a 1.55 line (24.8px). The News post has its own 15.5px body since #1127.
    const news = { size: '16px', line: '24.8px' };
    for (const lang of ['de', 'en']) {
      await page.locator('#ob-lang').selectOption(lang);
      for (const view of ['profile', 'login', 'mail'] as const) {
        if (view === 'profile') await page.click('#ob-new');
        if (view === 'login') await page.click('#ob-login');
        if (view === 'mail') {
          await page.fill('#ob-email', 'a@b.test');
          await page.click('#ob-login-send');
          await expect(page.locator('#ob-mail')).toBeVisible();
        }
        const root = view === 'profile' ? '#ob-profile' : view === 'login' ? '#ob-login-form' : '#ob-mail';
        const metrics = await page.locator(root).evaluate(el => {
          const visible = (e: Element) => e.getClientRects().length > 0;
          const headings = [...document.querySelectorAll('h1')].filter(visible).map(e => ({ id: e.id, text: e.textContent, size: getComputedStyle(e).fontSize, color: getComputedStyle(e).color }));
          // The legal row under the buttons is no body copy: it keeps the 14px link style of the start view (#2317).
          const text = [...el.querySelectorAll<HTMLElement>('*')].filter(e => visible(e) && !e.matches('.rl, option') && !e.closest('button, .chip, .btn, .legal-links') && [...e.childNodes].some(n => n.nodeType === Node.TEXT_NODE && n.textContent?.trim()));
          // Control text follows --ctl-font (15px); it only has to stay at or above the 13px floor (#1114). The close X shows no text: its label only names it (#2309).
          const control = [...el.querySelectorAll<HTMLElement>(':is(button, .chip, .btn):not(.pclose)')].filter(visible).map(e => ({ text: e.textContent, size: getComputedStyle(e).fontSize }));
          return { headings, control, text: text.map(e => ({ tag: e.tagName, text: e.textContent, size: getComputedStyle(e).fontSize })),
            body: [...el.querySelectorAll('p:not(.legal-links), small')].filter(visible).map(e => ({ size: getComputedStyle(e).fontSize, line: getComputedStyle(e).lineHeight })) };
        });
        expect.soft(metrics.headings).toHaveLength(1);
        expect.soft(metrics.headings[0]?.id).toBe(`ob-${view}-heading`);
        expect.soft(metrics.headings[0]).toMatchObject({ size: '22px', color: 'rgb(255, 210, 31)' });
        await expect.soft(page.locator('#m-onboard')).toHaveAccessibleName(metrics.headings[0]?.text ?? 'missing heading');
        await expect.soft(page.locator('#m-title')).toBeHidden({ timeout: 100 });
        for (const body of metrics.body) {
          expect.soft(body.size).toBe(news.size);
          // WebKit serializes 24.8px as 24.799999px; compare exact CSS float values, with no numeric tolerance.
          expect.soft(Math.fround(parseFloat(body.line))).toBe(Math.fround(parseFloat(news.line)));
        }
        for (const control of metrics.control) expect.soft(parseFloat(control.size), control.text ?? 'control').toBeGreaterThanOrEqual(13);
        for (const text of metrics.text) expect.soft(parseFloat(text.size), text.text ?? text.tag).toBeGreaterThanOrEqual(parseFloat(news.size));
        if (view === 'profile') await page.click('#ob-back');
        if (view === 'mail') await page.click('#ob-login-back');
      }
    }
  });
}

test('Snowman swatch is distinct from White; an unowned Snowman is not listed (#1236)', async ({ page }) => {
  let frame = await openCase(page, 'wardrobe-snowman-owned', { query: '&verify=off' });
  await expect(frame.locator('#inv-grid .inv-main[data-part="Schneemann"] .inv-color')).toHaveCSS('background-image', /data:image\/svg/);
  await expect(frame.locator('#inv-grid .inv-main[data-part="Weiß"] .inv-color')).toHaveCSS('background-image', 'none');
  frame = await openCase(page, 'wardrobe-snowman-hidden', { query: '&verify=off' });
  await expect(frame.locator('#inv-grid .inv-main[data-part="Schneemann"]')).toHaveCount(0);
});

test('home: empty, full, locked and career play histories render their declared states', async ({ page }) => {
  for (const [id, state] of [['home-history-empty', 'history-empty'], ['home-history-full', 'history-full'], ['home-history-locked', 'history-locked'], ['home-history-career', 'history-career']]) {
    const frame = await openCase(page, id);
    await expect(frame.locator('.home-quick button')).toHaveCount(3);
    const rows = await page.locator(`#expectations li[data-state="${state}"]`).all();
    expect(rows.length, state).toBeGreaterThan(0);
    for (const row of rows) await expect(row).toHaveAttribute('data-status', 'pass');
    await expect(page.locator('#diagnostics')).toHaveText('');
  }
});

test('home: the Career quick play button opens the career screen from home, no match (#1839, #2408)', async ({ page }) => {
  const frame = await openCase(page, 'home-history-career');
  await settleHome(frame);
  await frame.locator('.home-quick [data-quick="career"]').click();
  await expect(page.locator('#events')).toContainText('career.open: "menu"');
  await expect(page.locator('#events')).not.toContainText('career.start');
});

// #1441: on a phone each VS plate keeps its mark and name on one line; level or difficulty sits below; nothing leaves the board.
for (const id of ['setup-vs-bot-names', 'setup-vs-two-names']) {
  for (const locale of ['de', 'en']) {
    test(`${id} keeps one name line per plate at 320, 375 and 390 wide (${locale})`, async ({ page }) => {
      for (const width of [320, 375, 390]) {
        await page.setViewportSize({ width, height: 800 });
        await openCase(page, id, { frame: true, query: `&verify=off&locale=${locale}` });
        await expect(page.locator('#m-vs .pl')).toHaveCount(2);
        const plates = await page.locator('#m-vs .pl').evaluateAll(els => els.map(pl => {
          const name = pl.querySelector('.pname b')!, range = document.createRange(); range.selectNodeContents(name);
          const nameBox = name.getBoundingClientRect(), mark = pl.querySelector('.pname .inline-icon')?.getBoundingClientRect() ?? null;
          const detail = pl.querySelector('.pn > small')?.getBoundingClientRect() ?? null, board = document.getElementById('cardwrap')!.getBoundingClientRect(), box = pl.getBoundingClientRect();
          const markMid = mark ? (mark.top + mark.bottom) / 2 : null;
          return {
            lines: new Set([...range.getClientRects()].filter(r => r.width > 0).map(r => Math.round(r.top))).size,
            markOnNameLine: markMid === null || (markMid > nameBox.top && markMid < nameBox.bottom && mark!.right <= nameBox.left + 1),
            detailBelow: detail === null || detail.top >= nameBox.bottom - 1,
            inBoard: box.left >= board.left - 0.5 && box.right <= board.right + 0.5,
          };
        }));
        expect(plates, `${id} ${locale} ${width}px`).toEqual(plates.map(() => ({ lines: 1, markOnNameLine: true, detailBelow: true, inBoard: true })));
      }
    });
  }
}

for (const state of ['next-tier-paid', 'next-tier-unpaid', 'reward-offline']) {
  test(`achievement next tier reward: ${state}`, async ({ page }) => {
    await openVerifiedFrame(page, 'stats-achievement-no-gold', state);
    const row = page.locator(`#pf-ach [data-ach="${state === 'next-tier-unpaid' ? 'replays' : 'wins'}"]`);
    if (state === 'next-tier-unpaid') {
      await expect(row.locator('.ach-no-gold')).toHaveText('Kein Gold');
      await expect(row.locator('.ach-gold, button')).toHaveCount(0);
    } else {
      await expect(row.locator('.ach-gold > span[aria-hidden=true]')).toHaveText('+100');
      await expect(row.locator('button')).toHaveAccessibleName(/20 Gold/);
      if (state === 'reward-offline') await expect(row.locator('button')).toBeDisabled();
    }
  });
}

for (const offline of [false, true]) {
  test(`achievement reward pending explains ${offline ? 'offline' : 'live'} rewards`, async ({ page }) => {
    await openVerifiedFrame(page, 'stats-achievement-no-gold', offline ? 'reward-pending-offline' : 'reward-pending');
    const wins = page.locator('#pf-ach [data-ach="wins"]');
    await expect(wins.locator('.ach-reward-pending')).toHaveText(offline ? 'Braucht Verbindung' : 'Gold erst nach Serverbestätigung');
    await expect(wins.locator('.mark')).toHaveAccessibleName('erreicht');
    await expect(wins.locator('button, .ach-no-gold')).toHaveCount(0);
    await expect(wins.locator('.pips .on')).toHaveCount(2);
  });
}

for (const locale of ['de', 'en']) for (const width of [390, 1280]) {
  test(`achievement no gold preserves reached tiers and offers only server gold (${locale}, ${width})`, async ({ page }) => {
    await openCase(page, 'stats-achievement-no-gold', { frame: true, query: `&state=mixed-gold&locale=${locale}` });
    await page.setViewportSize({ width, height: 844 });
    const wins = page.locator('#pf-ach [data-ach="wins"]'), rally = page.locator('#pf-ach [data-ach="rally"]');
    await expect(wins.locator('button.ach-claim')).toHaveAccessibleName(locale === 'de' ? /20 Gold/ : /20 gold/);
    await expect(wins.locator('.ach-no-gold')).toHaveText(locale === 'de' ? 'Kein Gold' : 'No gold');
    await expect(rally).not.toHaveClass(/locked/);
    await expect(rally.locator('.ach-no-gold')).toHaveText(locale === 'de' ? 'Kein Gold' : 'No gold');
    await expect(rally.locator('.pips .on')).toHaveCount(4);
    await expect(rally.locator('button')).toHaveCount(0);
    const bounds = await wins.evaluate(row => {
      const text = row.querySelector('.ach-txt')!.getBoundingClientRect(), button = row.querySelector('button')!.getBoundingClientRect();
      return { textRight: text.right, buttonLeft: button.left, scrollWidth: row.scrollWidth, width: row.clientWidth };
    });
    expect(bounds.textRight).toBeLessThanOrEqual(bounds.buttonLeft);
    expect(bounds.scrollWidth).toBeLessThanOrEqual(bounds.width);
  });
}

test('settings: Display groups graphics and names both switches, with keyboard order', async ({ page }, info) => {
  await openVerifiedFrame(page, 'settings-default', 'tab-display');
  await page.screenshot({ path: info.outputPath('display-default.png') });
  await expect(page.locator('#c-fx button.chip')).toHaveCount(5);
  await expect(page.locator('#s-display .row > .rl')).toHaveText(['Vollbild', 'Grafik', 'Gimmicks', 'FPS-Anzeige', 'Bildschirmwackeln', 'Zoomstufe']);
  await expect(page.locator('[data-i18n="screens.settings.extras"]')).toHaveCount(0);
  await expect(page.getByRole('switch', { name: 'Gimmicks' })).toBeVisible();
  await expect(page.getByRole('switch', { name: 'FPS-Anzeige' })).toBeVisible();
  await expect(page.getByRole('switch', { name: 'Bildschirmwackeln' })).toBeVisible();
  await page.locator('#c-fx button').first().focus();
  for (let index = 0; index < 5; index++) {
    await expect(page.locator('#c-fx button').nth(index)).toBeFocused();
    await page.keyboard.press('Tab');
  }
  for (const id of ['c-gimmicks', 'c-fps', 'c-shake']) {
    const sw = page.locator(`#${id} button`);
    await expect(sw).toBeFocused();
    const before = await sw.getAttribute('aria-checked');
    await page.keyboard.press('Space');
    await expect(sw).toBeFocused();
    await expect(sw).toHaveAttribute('aria-checked', String(before !== 'true'));
    await page.keyboard.press('Tab');
  }
});

test('settings: Purist Display state verifies directly for review', async ({ page }, info) => {
  await openVerifiedFrame(page, 'settings-purist', 'purist');
  await expect(page.getByRole('switch', { name: 'Gimmicks' })).toBeDisabled();
  await expect(page.getByRole('switch', { name: 'Gimmicks' })).toHaveAttribute('aria-checked', 'false');
  await page.screenshot({ path: info.outputPath('display-purist.png') });
});

// #1699 (relay round 29): the inactive rank in the profile header wrapped over several lines in the narrow column. The short
// label must keep one line in every language, on the narrowest phone too; the full reason stays in its title.
for (const width of [320, 390, 768, 1280]) for (const locale of LANGS) {
  test(`profile header inactive rank fits one line (${locale}, ${width} px)`, async ({ page }) => {
    await loadLang(locale); setLang(locale);
    const frame = await openCase(page, 'profile-rank-inactive', { query: `&locale=${locale}&viewport=${width}x700&verify=off` });
    const rank = frame.locator('#pf-rank');
    await expect(rank).toBeVisible();
    // One client rect per line box of the label text.
    const lines = await rank.evaluate(el => { const r = el.ownerDocument.createRange(); r.selectNodeContents(el); return new Set([...r.getClientRects()].map(x => Math.round(x.top))).size; });
    expect(lines, 'line count of the header rank').toBe(1);
  });
}

// #1699: the 30-day rule and the regional boards have their own tip, outside the Hide-me row, so every signed-in player reads it.
for (const locale of LANGS) {
  test(`leaderboard rules tip fits the phone row and names the rules (${locale})`, async ({ page }) => {
    await loadLang(locale); setLang(locale);
    // The leaderboard card fills its frame (#2313): a taller page keeps the frame's bottom rows inside the page viewport.
    await page.setViewportSize({ width: 1600, height: 1600 });
    const frame = await openCase(page, 'leaderboard', { query: `&locale=${locale}&viewport=320x700&verify=off` });
    const row = frame.locator('#lb-rulesrow'), help = row.locator('.helpbtn'), panel = row.getByRole('tooltip', { includeHidden: true });
    await expect(row).toBeVisible();
    await expect(help).toHaveAccessibleName(t('screens.leaderboard.rules'));
    expect(await row.evaluate(el => el.scrollWidth <= el.clientWidth), 'the label and help control fit the phone row').toBe(true);
    await help.click();
    await expect(panel).toHaveText(`${t('screens.leaderboard.activeHint', { days: 30 })} ${t('screens.leaderboard.regionHint')}`);
  });
}


for (const state of ['claims-open', 'claims-server', 'claims-pending', 'claims-unpaid']) {
  test(`achievement home badge follows claimable rows: ${state}`, async ({ page }) => {
    await loadLang('en'); setLang('en');
    await openVerifiedFrame(page, 'home-ach-claims', state, 'noon', { locale: 'en' });
    const badge = page.locator('#m-ach1-badge'), entry = page.locator('#m-ach1');
    const count = state === 'claims-open' ? 16 : state === 'claims-server' ? 1 : 0;
    if (count) {
      await expect(badge).toBeVisible();
      await expect(badge).toHaveText(String(count));
      await expect(entry).toHaveAccessibleName(`${t('menu.main.achievements')} · ${t('screens.ach.openClaims', { n: count })}`);
    } else {
      await expect(badge).toBeHidden();
      await expect(entry).not.toHaveAttribute('aria-label');
    }
  });
}

test('asset galleries show the live artwork, filter variants and find sets by their contents', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openCase(page, 'home-profile', { query: 'locale=en' });
  const browse = page.locator('#browser > summary');
  await browse.click();
  await page.getByRole('link', { name: 'Assets', exact: true }).click();
  await expect(page.locator('#case-id')).toHaveText('registry-items');
  const frame = preview(page);
  const search = frame.getByLabel('Search assets');
  const category = frame.getByLabel('Asset category');
  const grid = frame.locator('.asset-grid');
  await expect(search).toBeVisible();
  await expect(frame.locator('.asset-tints')).toBeInViewport();
  await expect(frame.locator('#menubtn')).toBeHidden();
  expect(await grid.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  await search.fill('cap:rot');
  await expect(grid.locator('figure:visible code')).toHaveText(['cap:rot']);
  await category.selectOption({ label: 'Eyes' });
  await expect(frame.locator('output')).toContainText('No matches');
  await search.fill('');
  await expect(grid.locator('[data-registry-member="roundeyes"]')).toBeVisible();
  await expect(grid.locator('[data-registry-member="cap"]')).toBeHidden();
  await category.selectOption('');
  for (const id of ['registry-items', 'registry-sets', 'registry-career', 'registry-colors']) {
    if (id !== 'registry-items') {
      await browse.click();
      await page.locator(`[data-case-id="${id}"]`).click();
    }
    await expect(page.locator('#preview-state')).toHaveText('Rendered');
    const result = await grid.locator('canvas').evaluateAll(nodes => nodes.map(node => {
      const canvas = node as HTMLCanvasElement;
      const pixels = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
      return pixels.some((channel, i) => i % 4 === 3 && channel !== 0);
    }));
    expect(result.length).toBe(await grid.locator('figure').count());
    expect(result.length).toBeGreaterThan(0);
    expect(result.every(Boolean), id).toBe(true);
    if (id === 'registry-sets') {
      await search.fill('cap:rot');
      await expect(grid.locator('figure:visible code')).toHaveText(['lifeguard']);
    }
  }
});
