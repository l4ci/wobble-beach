import { EVENT_CONTROL, showTile } from '../support/play-panel';
import { pickSetupInput } from './menu-entry';
import { openReplayFixture, openReplayListFixture, finishedReplays } from './replay-viewer-helpers';
import { expect, type BrowserContext, type Page } from '@playwright/test';
import type { Daytime } from '../../src/data/daytime';
import { NEWS } from '../../src/data/news';
import type { SeasonId } from '../../src/data/seasons';
import { RANKED } from '../../src/config/match-policy';
import { SCORE_FX_FRAMES } from '../../src/game/hud-state';
import { linkedSaves } from './account-saves';
import { PRESETS, kontoDocs, achievementRewardDocs, conflictRewardTiers, twoKontoDocs } from './presets';
import { waitForBuildBoot } from './wait-for-state';
import { stubApi } from '../support/cloud-api';

declare global {
  interface Window {
    __tick(n?: number): void;
  }
}

export interface Scenario {
  name: string;
  preset: keyof typeof PRESETS;
  viewport: 'desktop' | 'mobile';
  /** Pixel-compare against the stored PNG in __refs__/. */
  compare: 'ref';
  /**
   * Declares "this scenario must render the same pixels as `<name>`": the screenshot is compared against that
   * scenario's ref file (same tolerance), so it owns no PNG and UPDATE_REFS writes none for it. The target must
   * exist and must not use `sameAs` itself (compare.spec.ts checks both).
   */
  sameAs?: string;
  /**
   * Compare only this element (CSS selector, first match) instead of the full frame. A small icon row is a tiny share
   * of a full-frame capture, so a swapped icon can pass the ratio there (#1229); the crop makes it the whole image.
   * Crop scenarios own their ref, skip the control-size walk (their base scenario runs it) and need `cropOf`.
   */
  crop?: string;
  /** Skip WebKit when a scenario needs Chromium CDP or plays a bot match that takes minutes there. */
  chromiumOnly?: boolean;
  /** Appended to the page URL (e.g. '?wbdebug=1' enables the debug hook). */
  query?: string;
  /** Time of day of the build page (via `__wbDebug.pinDaytime`); default 'noon' so the scenarios do not depend on chance. */
  daytime?: Daytime;
  /** Explicitly pinned calendar; omitted seasons disable seasonal selection. */
  season?: SeasonId;
  /** Browser language of the page (default 'de-DE': scenarios run in German). */
  locale?: string;
  /** Run against the build with the account API (`dist-cloud`); API calls answer as a guest. */
  cloud?: boolean;
  /** Per-state API answers, registered after the default guest reply (later routes win). */
  routes?(context: BrowserContext): Promise<void>;
  /** With `cloud`: `/api/account` answers with a signed-in session instead of 401. */
  signedIn?: boolean;
  run(page: Page): Promise<void>;
}

export const tick = (page: Page, n: number) => page.evaluate((k) => window.__tick(k), n);
// Make CSS animations independent of real time: finite ones jump to their end state, infinite ones
// freeze at t=0. Otherwise Playwright clicks land on slightly different points (moving the blobs'
// eyes in the menu) and rotated text rasterises at different sub-pixel phases.
// Coverage gap: this means animation parity (keyframes, timing) is NOT compared, only end states.
export const finishAnimations = (page: Page) =>
  page.evaluate(() => {
    for (const a of document.getAnimations()) {
      if (a.effect?.getComputedTiming().endTime !== Infinity) a.finish();
      else { a.pause(); a.currentTime = 0; }
    }
  });

/**
 * Resize the viewport and let the app follow it in exactly one harness tick. The old poll ticked the clock on every
 * attempt, and the number of attempts depends on real time: the menu character's animation ran one frame more or less
 * from run to run (sunglasses highlight, 1 to 4 changed pixels). Only real-time waits poll now; the tick count is fixed.
 */
export const setViewport = async (page: Page, size: { width: number; height: number }) => {
  const willChange = await page.evaluate((z) => {
    const w = window as unknown as { __resized?: boolean };
    w.__resized = false;
    addEventListener('resize', () => { w.__resized = true; }, { once: true });
    return innerWidth !== z.width || innerHeight !== z.height;
  }, size);
  await page.setViewportSize(size);
  // The app lays out by visualViewport, which WebKit updates after innerWidth.
  await expect.poll(() => page.evaluate(() => [innerWidth, innerHeight, visualViewport?.width ?? innerWidth, visualViewport?.height ?? innerHeight])).toEqual([size.width, size.height, size.width, size.height]);
  // The resize event can come after the size changed; the app reads it in the next tick. A device that already had this size fires none.
  if (willChange) await expect.poll(() => page.evaluate(() => (window as unknown as { __resized?: boolean }).__resized), { timeout: 1000 }).toBe(true).catch(() => {});
  const followed = await page.evaluate(() => { window.__tick(1); return Math.abs(document.body.clientWidth - innerWidth) < 1; });
  expect(followed, `the app follows a ${size.width}x${size.height} viewport in one tick`).toBe(true);
};

/**
 * The PLAY panel lifts the scene and a setup lowers it again (#3084). Two frames with the camera at its goal in between: more frames would
 * move the sea and every later match. Works with `SCENE_QUERY` only; elsewhere the camera is on its way or not the subject.
 */
const SCENE_QUERY = '?wbdebug=1';
const settleScene = async (page: Page) => {
  await tick(page, 1);
  await page.evaluate(() => { const camera = window.__wbDebug?.session().camera; if (camera) { Object.assign(camera.cur, camera.to); camera.t = camera.dur; } });
  await tick(page, 1);
};

/** Header flow coverage at the same three sizes, with real rendered screen content. */
const headerScenarios: Scenario[] = (['modes', 'online', 'room', 'bot', '2p', 'tournament'] as const).flatMap(screen =>
  // The bot setup at 844x240 rendered the same pixels as the 2p one (same step-2 card), so only 2p and tournament have a short layout (#2768).
  (screen === '2p' || screen === 'tournament'
    ? ['desktop', 'compact', 'portrait', 'short'] as const : ['desktop', 'compact', 'portrait'] as const).map(layout => ({
    name: `header-${screen}-${layout}`, preset: screen === '2p' ? 'twoPlayers' : 'player',
    viewport: layout === 'portrait' ? 'mobile' : 'desktop', compare: 'ref', query: SCENE_QUERY,
    run: async (page: Page) => {
      // Navigate before shrinking: WebKit's automatic offscreen click scrolling needs a live rAF clock.
      await setViewport(page, { width: 1280, height: 800 });
      // Hold the signaling connection before a response so the room's waiting state is stable.
      if (screen === 'room') {
        await page.routeWebSocket(/.*/, () => {});
      }
      if (screen === 'modes') await openModes(page);
      // The lobby opens from Invite a friend, the room from Quick match: both stand on the Online tab (#1426).
      else if (screen === 'online' || screen === 'room') { await openModes(page); await pressTile(page, screen === 'room' ? '#oc-quick' : '#oc-friend'); await tick(page, 2); }
      else await openSetup(page, screen);
      await setViewport(page, layout === 'desktop' ? { width: 1280, height: 800 }
        : layout === 'compact' ? { width: 844, height: 390 } : layout === 'short' ? { width: 844, height: 240 } : { width: 390, height: 844 });
      await settleScene(page);
      if (layout === 'short') {
        // Show the actual usable options after scrolling the title above the clip edge.
        await page.evaluate(() => document.fonts.ready);
        await finishAnimations(page);
        const root = page.locator(screen === 'tournament' ? '#m-tour' : '#m-step2');
        // Both setup screens scroll their own card inside the board.
        await root.locator(screen === 'tournament' ? '.rule-set button:visible:enabled' : ':scope > .sect button:visible:enabled').first().evaluate(el => {
          const area = el.closest<HTMLElement>('#m-step2, #m-tour')!;
          area.scrollTop += (el.closest('.row') ?? el).getBoundingClientRect().top - area.getBoundingClientRect().top - 8;
        });
      }
      await page.mouse.move(0, 0);
      await tick(page, 1);
    },
  })));

const click = async (page: Page, sel: string) => {
  await page.locator(sel).waitFor();
  await finishAnimations(page);
  await page.locator(sel).click();
};
/** Selects a wardrobe tab (#2934), as `pickTab` in wardrobe-tabs.ts: its category button, and for a season, while two or more run, its button above the items. */
const pickTab = async (page: Page, tab: string) => {
  const season = `#inv-subcats:not([hidden]) [data-chip="${tab}"]`;
  if (!tab.startsWith('seasonal:')) await click(page, `#inv-cats [data-chip="${tab}"]`);
  else if (!await page.locator(season).count()) await click(page, '#inv-cats [data-chip="seasons"]');
  if (await page.locator(season).count()) await click(page, season);
};
/** The wardrobe opens on Colour (#2608); the head-parts references were taken with the head category chosen. */
const headTab = (page: Page) => pickTab(page, 'head-top');

const settleMenuScene = async (page: Page) => {
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await finishAnimations(page);
  await tick(page, 25);
};

/** #1406: saved stats with open achievement claims (games at tier 2, nothing claimed), then a fresh boot reads them. */
const withOpenClaims = async (page: Page) => {
  await page.evaluate(() => {
    const key = 'bv.stats.prof0001', stats = JSON.parse(localStorage.getItem(key)!);
    stats.games = 60; delete stats.achClaims;
    localStorage.setItem(key, JSON.stringify(stats));
  });
  await page.reload(); await waitForBuildBoot(page, 30_000);
  await page.evaluate(() => window.__wbDebug!.pinDaytime('noon'));
  await tick(page, 5);
};
/**
 * #1406: a claim button must never squeeze a row title into a break inside a word (phone card of 390px).
 * Every space-separated word of every row title must lie on one line: a word split across lines has two client rects.
 */
const expectWholeTitles = async (page: Page) => {
  const broken = await page.evaluate(() => [...document.querySelectorAll('#pf-ach .achr b')].flatMap(b => {
    const node = b.firstChild;
    if (!node || node.nodeType !== Node.TEXT_NODE) return [];
    const text = node.textContent ?? '', out: string[] = [];
    for (const m of text.matchAll(/\S+/g)) {
      const range = document.createRange(); range.setStart(node, m.index); range.setEnd(node, m.index + m[0].length);
      const tops = new Set([...range.getClientRects()].map(r => Math.round(r.top)));
      if (tops.size > 1) out.push(m[0]);
    }
    return out;
  }));
  expect(broken, 'achievement titles broken inside a word').toEqual([]);
};

const openModes = async (page: Page) => {
  await click(page, '#m-playbig');
  await settleScene(page);
  // The tile pictures load with the screen (#2812); a hidden tile (career for a purist) stays undrawn, and so do the playtest's until its tab opens.
  await expect(page.locator('#m-sub :not(#mg-playtest[hidden]) > .modebtn:not([hidden]) > .mode-scene:not([data-ready])')).toHaveCount(0);
};
/** Presses a tile of the open panel after its tab. */
const pressTile = async (page: Page, selector: string) => { await showTile(page, selector); await click(page, `#m-sub ${selector}`); };
// 2 players is locked on phone viewports without a second input device (#79): the mobile scenarios
// play the split screen like a tablet with a mouse attached (only `any-hover` is reported,
// `hasFine` stays as at load; the lock reads live).
const allowTwoPlayer = (page: Page) => page.evaluate(() => {
  const mm = window.matchMedia.bind(window);
  window.matchMedia = q => q === '(any-hover:hover)' ? { ...mm(q), matches: true } as MediaQueryList : mm(q);
});
const openSetup = async (page: Page, mode: string) => {
  if (mode === '2p') await allowTwoPlayer(page);
  await openModes(page);
  await pressTile(page, `.modebtn[data-mode="${mode}"]`);
  await settleScene(page);
};
/** `screens.device.touch` in the 8 languages (the 320px quest notice check runs the match in each). */
const TOUCH_DEVICE = 'Touch|Táctil|Dokunmatik|Dotyk|Tactile';
export const startMatch = async (page: Page, mode: string) => {
  await openSetup(page, mode);
  if (mode === '2p' && page.url().includes('/dist/')) {
    // Gameplay references keep their original controls; players now resolve assignments explicitly.
    const fine = await page.evaluate(() => matchMedia('(any-pointer:fine)').matches);
    const slots = page.locator('#m-slots > .slot');
    for (const [i, label] of (fine ? ['WASD', '← ↑ →'] : [TOUCH_DEVICE, TOUCH_DEVICE]).entries()) {
      await pickSetupInput(slots.nth(i).locator(':scope > .chips').last(), new RegExp(label));
    }
  }
  await click(page, '#m-play');
};
/** The editor of the active profile: menu of the profile button, "My profile", Edit. */
const openProfileEditor = async (page: Page) => {
  await click(page, '#m-profile1');
  await click(page, '#pm-me');
  await click(page, '#me-edit');
  await tick(page, 2);
};
/** The menu of the profile button, after its wobbles are drawn. */
const openProfileMenu = async (page: Page) => {
  // The harness has no device cloud; its failure toast is not the subject of these scenarios.
  await page.addStyleTag({ content: '#toast{visibility:hidden}' });
  await click(page, '#m-profile1');
  await tick(page, 2);
  await expect(page.locator('#pm-board .beach-figure canvas').first()).toBeAttached();
  await expect(page.locator('#pm-board canvas:not([data-ready])')).toHaveCount(0);
};
/** The Account window, opened from the account line of the profile menu. */
const openAccount = async (page: Page) => {
  await click(page, '#m-profile1');
  await click(page, '#pm-account');
  await tick(page, 2);
  await expect(page.locator('#m-account')).toBeVisible();
  // The window reads the session on entry; capture after the guest reply, not the busy state.
  await expect(page.locator('#account-email')).toBeEnabled();
  // The harness has no device cloud; its failure toast is not the subject of these scenarios.
  await page.addStyleTag({ content: '#toast{visibility:hidden}' });
  await tick(page, 1);
};
/** Account states behind a signed-in session; each answers the account API the way the state needs. */
type KontoApi = 'conflict' | 'conflict-live' | 'ready' | 'two-profiles' | 'error' | 'device' | 'delete-unavailable' | 'delete-sent';
const KONTO_SESSION = { accountId: 'acc1', isAdmin: false, email: 'hello@volkerotto.net', csrfToken: 'csrf' };
const kontoApi = (state: KontoApi) => async (context: BrowserContext) => {
  const linked = linkedSaves(state === 'two-profiles' ? twoKontoDocs : kontoDocs('Volker', 80, 41, 900));
  await stubApi(context, { session: KONTO_SESSION, answer: (route, path, request) => {
    if (path === '/api/account/achievements/p1' && (state === 'conflict' || state === 'conflict-live')) return route.fulfill({ json: conflictRewardTiers });
    if (state === 'two-profiles' || state === 'ready' || state === 'delete-unavailable' || state === 'delete-sent') { const save = linked(route, path, request); if (save) return save; }
    if (path === '/api/v4/account/saves' && request.method() === 'GET') {
      if (state === 'error') return route.fulfill({ status: 503, json: {} });
      // The account moved on to revision 4 while this device kept playing from revision 3.
      if (state === 'conflict') return route.fulfill({ json: { device: { collection: kontoDocs('Volker', 14, 5, 120), revision: 1, linked: true }, account: { collection: kontoDocs('Volker', 85, 41, 900), revision: 4 } } });
      // The same conflict once the server owns the economy (#1347): the reply says so and the popup adds its note.
      if (state === 'conflict-live') return route.fulfill({ json: { device: { collection: kontoDocs('Volker', 14, 5, 120), revision: 1, linked: true }, account: { collection: kontoDocs('Volker', 85, 41, 900), revision: 4 }, economy: 'live' } });
      return route.fulfill({ json: { device: { collection: kontoDocs('Volker', 14, 5, 120), revision: 1, linked: true }, account: { collection: kontoDocs('Volker', 80, 41, 900), revision: 3 } } });
    }
    if (path === '/api/v4/account/saves/poll') return route.fulfill({ json: { unchanged: true } });
    if (path === '/api/account/delete-link' && state === 'delete-unavailable') return route.fulfill({ status: 503, json: {} });
    if (path === '/api/account/delete-link' && state === 'delete-sent') return route.fulfill({ status: 202, json: { status: 'sent' } });
    if (path === '/api/v4/account/saves/select') return route.fulfill({ json: { collection: kontoDocs('Volker', 80, 41, 900), revision: 4 } });
    return undefined;
  } });
};
/** The Account window after the status line settled on the text of the state. */
const openKonto = (text: RegExp, then?: (page: Page) => Promise<void>) => async (page: Page) => {
  await openAccount(page);
  await expect(page.locator('#account-status')).toContainText(text);
  await then?.(page);
  await tick(page, 1);
};
/** Scroll the open deletion box into the viewport and wait until the scroll came to rest there. */
const showDeletionBox = async (page: Page) => {
  const box = page.locator('#account-del-box');
  await expect(box).toBeVisible();
  await box.scrollIntoViewIfNeeded();
  await expect.poll(async () => {
    const a = await box.evaluate((el) => { const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, vh: innerHeight }; });
    await tick(page, 1);
    const b = await box.evaluate((el) => el.getBoundingClientRect().top);
    return a.top >= 0 && a.bottom <= a.vh && a.top === b;
  }).toBe(true);
};
const KONTO_STATES: { name: string; preset: keyof typeof PRESETS; api?: KontoApi; run: (page: Page) => Promise<void> }[] = [
  // An email link arriving in the URL fragment opens the Account window and waits for the user's confirmation.
  { name: 'pending', preset: 'player', run: async (page) => {
    await page.evaluate(() => { location.hash = 'account-token=link-token'; });
    await tick(page, 2);
    await expect(page.locator('#m-account')).toBeVisible();
    await expect(page.locator('#account-status')).toContainText('Anmeldelink empfangen');
    await page.addStyleTag({ content: '#toast{visibility:hidden}' });
    await tick(page, 1);
  } },
  { name: 'ready', preset: 'playerAccount', api: 'ready', run: openKonto(/Spielstand gesichert/) },
  // The two saves differ: the popup opens on its own in the menu; Decide later puts it away and the status line keeps the choice.
  { name: 'conflict', preset: 'playerConflict', api: 'conflict', run: async (page) => {
    await click(page, '#save-conflict [data-act="later"]');
    await expect(page.locator('#save-conflict')).toBeHidden();
    await openKonto(/Synchronisierungskonflikt/)(page);
  } },
  // The popup itself, on its selection step and on the confirm step.
  { name: 'save-conflict', preset: 'playerConflict', api: 'conflict', run: async (page) => {
    await expect(page.locator('#save-conflict[open]')).toBeVisible();
    await page.addStyleTag({ content: '#toast{visibility:hidden}' });
    await tick(page, 30);   // the home camera's 350ms tween must be over, or the poles stand wherever the tween was caught
    await expect(page.locator('#m-quests-badge')).toBeVisible();
    await expect(page.locator('#m-quests-badge')).toHaveText('2');
  } },
  { name: 'save-conflict-economy-live', preset: 'playerConflict', api: 'conflict-live', run: async (page) => {
    await expect(page.locator('#save-conflict[open] .sc-note')).toBeVisible();
    await page.addStyleTag({ content: '#toast{visibility:hidden}' });
    await tick(page, 30);   // see save-conflict
    await expect(page.locator('#m-quests-badge')).toBeVisible();
    await expect(page.locator('#m-quests-badge')).toHaveText('2');
  } },
  { name: 'save-conflict-confirm', preset: 'playerConflict', api: 'conflict', run: async (page) => {
    await click(page, '#save-conflict [data-keep="other"]');
    await expect(page.locator('#save-conflict [data-act="confirm"]')).toBeVisible();
    await page.addStyleTag({ content: '#toast{visibility:hidden}' });
    await tick(page, 30);   // see save-conflict
    await expect(page.locator('#m-quests-badge')).toBeVisible();
    await expect(page.locator('#m-quests-badge')).toHaveText('2');
  } },
  { name: 'device', preset: 'player', api: 'device', run: openKonto(/noch nicht mit dem Konto verbunden/) },
  // The session ended earlier: every account call answers 401 and the line asks for a new login.
  { name: 'signed-out', preset: 'playerSignedOut', run: openKonto(/Abgemeldet · Gaststand aktiv/) },
  // Another tab changed the account root while the sync failed: its storage event pauses this tab.
  // The app reloads right after (bootstrap.ts, reason 'scope'); the aborted reload keeps the paused line on screen.
  { name: 'paused', preset: 'playerAccount', api: 'error', run: openKonto(/Synchronisation fehlgeschlagen/, async (page) => {
    // Let entry reads finish before aborting navigation. Clicking retry also refreshes the identity in parallel;
    // its late menu/achievement read races the aborted reload in WebKit. Deliver the actual cross-tab signal instead.
    await page.waitForLoadState('networkidle');
    await page.route((url) => url.pathname.endsWith('/index.html'), (route) => route.abort('aborted'));
    await page.evaluate(() => {
      const key = 'bv.accounts.v1', oldValue = localStorage.getItem(key)!;
      const root = JSON.parse(oldValue), newValue = JSON.stringify({ ...root, epoch: root.epoch + 1 });
      localStorage.setItem(key, newValue);
      window.dispatchEvent(new StorageEvent('storage', { key, oldValue, newValue, storageArea: localStorage }));
    });
    await expect(page.locator('#account-status')).toContainText(/Synchronisation pausiert/);
    await expect(page.locator('#account-status [data-action="refresh"]')).toHaveText('Erneut prüfen');
  }) },
  // The sync request fails: the line turns red and offers the one retry.
  { name: 'error', preset: 'playerSynced', api: 'error', run: openKonto(/Synchronisation fehlgeschlagen/) },
  // The deletion box in its request stage (e-mail proof still to ask for) and after the link was sent.
  { name: 'delete-request', preset: 'playerAccount', api: 'ready', run: openKonto(/Spielstand gesichert/, async (page) => {
    await click(page, '#account-del');
    await expect(page.locator('#account-del-go')).toBeVisible();
  }) },
  { name: 'delete-sent', preset: 'playerAccount', api: 'delete-sent', run: openKonto(/Spielstand gesichert/, async (page) => {
    await click(page, '#account-del');
    await click(page, '#account-del-go');
    await expect(page.locator('#account-del-cancel')).toHaveText('Ausblenden');
    await expect(page.locator('#account-del-go')).toBeHidden();
  }) },
  // The deletion request fails: the box opens on its own with the failure text, a retry and Ausblenden (#534).
  { name: 'delete-error', preset: 'playerAccount', api: 'delete-unavailable', run: openKonto(/Spielstand gesichert/, async (page) => {
    await click(page, '#account-del');
    await click(page, '#account-del-go');
    await expect(page.locator('#account-del-text')).toContainText('nicht verfügbar');
    await expect(page.locator('#account-del-cancel')).toHaveText('Ausblenden');
    await expect(page.locator('#account-del-go')).toBeEnabled();
  }) },
];
/**
 * The achievements on their tab of Goals (#3085), or My profile with the statistics (#3076) through the profile button; `address` uses
 * the addresses, for the statistics the former one.
 */
const openStats = async (page: Page, tab: 'stats' | 'ach', via: 'menu' | 'address' = 'menu') => {
  if (via === 'address') await page.evaluate(path => { location.hash = path; }, tab === 'ach' ? '#/profile/achievements' : '#/profile/stats');
  else if (tab === 'ach') { await click(page, '#m-quests'); await click(page, '#goals-tab-ach'); }
  else { await click(page, '#m-profile1'); await click(page, '#pm-me'); }
  await tick(page, 2);
  // The beach and the wobble load after the screen (#2881).
  if (tab === 'stats') await expect(page.locator('#me-body .beach canvas:not([data-ready])')).toHaveCount(0);
};
/**
 * The quest popup with a chosen board. The app activates a fresh board at boot; this rewrites its progress in storage and reloads,
 * so the popup renders the real quest rows. `state` per quest: open, partly (below the target; a one-step quest stays at 0), claimable
 * (target reached, gold waiting for the claim button, #1408) or credited (target reached and claimed: a receipt).
 */
type QuestShape = 'open' | 'partly' | 'claimable' | 'credited';
const openQuests = (plan: { daily: QuestShape[]; weekly: QuestShape[] }, tab: 'daily' | 'weekly' = 'daily') => async (page: Page) => {
  await page.evaluate((shape) => {
    const key = 'bv.stats.prof0001', stats = JSON.parse(localStorage.getItem(key)!);
    for (const period of ['daily', 'weekly'] as const) {
      stats.quests[period].quests.forEach((q: { id: string; typeId: string; target: number; progress: number; distinct: string[]; receipt?: string }, i: number) => {
        const how = shape[period][i] ?? 'open';
        q.progress = how === 'open' ? 0 : how === 'partly' ? (q.target > 1 ? Math.floor(q.target / 2) : 0) : q.target;
        // The codec ties W01-W03 progress to their distinct values and allows none elsewhere: rewrite them with the progress.
        const day = (i: number) => new Date(Date.parse(`${stats.quests.weekly.key}T00:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10);
        const value = ({ W01: day, W02: (i: number) => ['Blau', 'Rot', 'Grün'][i]!, W03: (i: number) => String(i) } as Record<string, (i: number) => string>)[q.typeId];
        q.distinct = value ? Array.from({ length: q.progress }, (_, i) => value(i)) : [];
        // The receipt means claimed; a claimable quest is finished without one.
        if (how === 'credited') q.receipt = `quest:${q.id}`; else delete q.receipt;
      });
    }
    localStorage.setItem(key, JSON.stringify(stats));
  }, plan);
  await page.reload();
  await waitForBuildBoot(page, 30_000);
  await page.evaluate(() => window.__wbDebug!.pinDaytime('noon'));
  await tick(page, 5);
  await click(page, '#m-quests');
  await tick(page, 2);
  await expect(page.locator('#m-quests-screen .quest-line')).not.toHaveCount(0);
  if (tab === 'weekly') { await click(page, '#goals-tab-weekly'); await tick(page, 2); }
};
/** Compact landscape and portrait phone sizes of the header scenarios, applied after opening the overlay. */
const resizeTo = async (page: Page, layout: 'compact' | 'portrait') => {
  await setViewport(page, layout === 'compact' ? { width: 844, height: 390 } : { width: 390, height: 844 });
  // The home layout observer re-aims the camera in a task of its own (#2584, app/menu-scene-layout.ts). Let that task run, then ease the camera
  // to its end, so the shot does not depend on whether the task came before or after the ticks.
  await page.waitForTimeout(100);   // negative, real wait: a timer of the page, not a state to poll
  await settleMenuScene(page);
};

/** Pause overview of a custom game listing every changed rule, at the three pause layouts. */
const pauseCustomScenarios: Scenario[] = (['desktop', 'compact', 'portrait'] as const).map(layout => ({
  name: `pause-custom-${layout}`, preset: 'twoPlayersCustom', viewport: layout === 'portrait' ? 'mobile' : 'desktop', compare: 'ref', query: '?wbdebug=1',
  run: async (page: Page) => {
    await startMatch(page, '2p');
    await tick(page, 10);
    await page.keyboard.press('Escape');
    await tick(page, 2);
    if (layout !== 'desktop') await resizeTo(page, layout);
    await finishAnimations(page);
  },
}));

const setup = (name: string, mode: string, viewport: 'desktop' | 'mobile' = 'desktop'): Scenario => ({
  name,
  preset: mode === '2p' ? 'twoPlayers' : mode === 'tournament' ? 'tournament' : 'player',
  viewport,
  compare: 'ref',
  query: SCENE_QUERY,
  run: (page) => openSetup(page, mode),
});

// Match end without a long match: score just short of the target, then run until the overlay appears
export const reachGameOver = async (page: Page, step = 100) => {
  await startMatch(page, '2p');
  await tick(page, 100);
  await page.evaluate(() => window.__wbDebug!.setScore([14, 0]));
  // One page round trip: a per-tick Playwright call (step 1 means up to 4000 of them) outlasts the test timeout in a loaded WebKit.
  await page.evaluate((step) => {
    const over = document.getElementById('gameover')!;
    for (let elapsed = 0; elapsed < 4000 && over.hidden; elapsed += step) window.__tick(step);
  }, step);
  await expectShown(page, '#gameover');
};
/** The notice of a finished quest (10 gold) in each of the 8 languages; the result scenarios run in de and en, the 320px width check in all. */
export const QUEST_READY_TEXTS = {
  de: 'Quest geschafft: 10 Gold abholen', en: 'Quest complete: claim 10 gold', es: 'Misión completada: cobra 10 de oro',
  it: 'Missione completata: riscuoti 10 oro', pl: 'Zadanie wykonane: odbierz 10 złota', fr: 'Quête terminée\u00a0: 10 or à prendre',
  tr: 'Görev tamam: 10 altını al', da: 'Mission klaret: hent 10 guld',
} as const;
export const QUEST_READY_NOTICE = new RegExp(`^(${Object.values(QUEST_READY_TEXTS).join('|')})$`);
/**
 * The result board with the quest notice in its one notice slot (#2647). The match ends with two notices due: the quest
 * notice comes when the quest save resolves (real time), the first-win notice 600 ms later on the harness clock. A bulk
 * tick across the match end can run those 600 ms before the save resolves, so the engines disagreed on which notice took
 * the slot. Stop on the winning frame and keep the clock frozen until the quest notice shows: the order a player gets.
 */
export const reachGameOverWithQuestNotice = async (page: Page) => {
  await reachGameOver(page, 1);
  await expect(page.locator('#toast .toast-item .tt')).toHaveText([QUEST_READY_NOTICE]);
};
/**
 * A real match finishes a quest and its progress saves; then the real persistence fence is held and the claim button pressed,
 * so the row shows the claim saving (#1408) without an invalid save document or presentation hook.
 */
const openSavingQuests = async (page: Page) => {
  await page.evaluate(() => {
    const key = 'bv.stats.prof0001', stats = JSON.parse(localStorage.getItem(key)!);
    const q = stats.quests.daily.quests[0];
    Object.assign(q, { typeId: 'D01', target: 1, progress: 0, gold: 5, distinct: [], params: {} });
    delete q.receipt;
    localStorage.setItem(key, JSON.stringify(stats));
  });
  await page.reload(); await waitForBuildBoot(page, 30_000);
  await page.evaluate(() => window.__wbDebug!.pinDaytime('noon'));
  await tick(page, 5); await startMatch(page, '2p'); await tick(page, 100);
  await page.evaluate(() => window.__wbDebug!.setScore([14, 0]));
  for (let elapsed = 0; elapsed < 4000 && await page.locator('#gameover').evaluate(e => (e as HTMLElement).hidden); elapsed += 100) await tick(page, 100);
  await expectShown(page, '#gameover');
  await click(page, '#go-exit'); await tick(page, 2);
  await page.addStyleTag({ content: '#toast{visibility:hidden}' });   // the messages of the match lie over the tabs for some seconds
  await click(page, '#m-quests'); await tick(page, 2);
  await expect(page.locator('.quest-line').first()).toHaveAttribute('data-quest-status', 'claimable');
  await page.evaluate(() => new Promise<void>(acquired => {
    // Closing the capture context releases the fence; keeping it here preserves the actual saving state for the screenshot.
    void navigator.locks.request('wobble-beach-storage', () => new Promise<void>(() => { acquired(); }));
  }));
  // The match can finish more than the first quest; the first row is the one-step quest set up above.
  await click(page, '.quest-line:first-child [data-quest-claim]'); await tick(page, 2);
  await expect(page.locator('.quest-line').first()).toHaveAttribute('data-quest-status', 'complete-pending');
  await expect(page.locator('.quest-line').first().locator('.quest-saving')).toBeVisible();
};
const expectShown = async (page: Page, sel: string) => {
  if (await page.locator(sel).evaluate(e => (e as HTMLElement).hidden)) throw new Error(`${sel} is hidden`);
};

/** Bottom card and button block do not overlap: visible gap (> 5px card shadow) and buttons in the viewport. */
const expectAwardsClearOfButtons = async (page: Page) => {
  const r = await page.evaluate(() => {
    const cards = [...document.querySelectorAll('#gameover .award')], btns = [...document.querySelectorAll('#gameover .board-foot button')];
    // A scrolling board body (#1204) clips its cards at its own bottom edge, above the footer.
    const clip = document.querySelector('#gameover .board-body')?.getBoundingClientRect().bottom ?? Infinity;
    const bottom = Math.min(clip, Math.max(...cards.map(c => c.getBoundingClientRect().bottom))), top = Math.min(...btns.map(b => b.getBoundingClientRect().top));
    return { cards: cards.length, gap: top - bottom, btnBottom: Math.max(...btns.map(b => b.getBoundingClientRect().bottom)), vh: innerHeight };
  });
  if (r.cards && r.gap < 8) throw new Error(`Karten überdecken Buttons: Abstand ${r.gap}px`);
  if (r.btnBottom > r.vh) throw new Error('Buttons extend beyond the viewport');
};

const openShowcase = async (page: Page) => {
  await click(page, '#m-gold');
  await settleMenuScene(page);
  await expectShown(page, '#m-inventory');
};

type SkinSel = { id: string; parts: string[] };
const pair = (a: string[], b: string[]): [SkinSel, SkinSel] => [{ id: 'bumps', parts: a }, { id: 'plain', parts: b }];
/** Hair styles in variant colours, once without and once with a cap; moustaches, one of them with sunglasses. */
const HAIR_SCENARIOS: { name: string; skins: [SkinSel, SkinSel] }[] = [
  { name: 'wobble-hair-a', skins: pair(['shorthair'], ['sidepart:blond']) },
  { name: 'wobble-hair-b', skins: pair(['curls:rot'], ['mohawk:schwarz']) },
  { name: 'wobble-hair-c', skins: pair(['longhair:grau'], ['bun:blond']) },
  { name: 'wobble-hair-d', skins: pair(['pigtails'], ['mullet:blond']) },
  { name: 'wobble-hair-e', skins: pair(['combover:grau'], ['combover']) },
  { name: 'wobble-hair-f', skins: pair(['pompadour'], ['afro']) },
  { name: 'wobble-hair-g', skins: pair(['dreadlocks:rot'], ['ponytail:schwarz']) },
  { name: 'wobble-hair-h', skins: pair(['lionmane'], ['spikyhair:blau']) },
  { name: 'wobble-hair-cap-a', skins: pair(['shorthair', 'cap'], ['sidepart:blond', 'cap:rot']) },
  { name: 'wobble-hair-cap-b', skins: pair(['curls:rot', 'cap'], ['mohawk:schwarz', 'cap:gelb']) },
  { name: 'wobble-hair-cap-c', skins: pair(['longhair:grau', 'cap'], ['bun:blond', 'cap:lila']) },
  { name: 'wobble-mustache-a', skins: pair(['walrus'], ['handlebar:schwarz']) },
  { name: 'wobble-mustache-b', skins: pair(['pencil:rot'], ['chevron:blond']) },
  { name: 'wobble-mustache-c', skins: pair(['fumanchu:grau', 'sunglasses'], ['walrus:schwarz', 'sunglasses:gelb', 'shorthair:schwarz']) },
];

export const SCENARIOS: Scenario[] = [
  ...headerScenarios,
  ...pauseCustomScenarios,
  ...(['desktop', 'portrait', 'landscape'] as const).map((size, level): Scenario => ({
    name: `event-popup-${size}`, preset: size === 'desktop' ? 'playerSignpost' : 'player', viewport: size === 'desktop' ? 'desktop' : 'mobile', compare: 'ref', query: SCENE_QUERY,
    async run(page) {
      await page.routeWebSocket('**/api/signal', socket => {
        socket.onMessage(() => socket.send(JSON.stringify({ t: 'error', code: 'bad-request' })));
      });
      if (size !== 'desktop') await setViewport(page, size === 'portrait' ? { width: 320, height: 568 } : { width: 844, height: 390 });
      await settleScene(page);
      await click(page, EVENT_CONTROL);
      await expect(page.locator('[data-event-status]')).toHaveText('Online nicht verfügbar oder Server-Update nötig. Bot bleibt verfügbar.');
      await click(page, `.event-body .chip[value="${level}"]`);
      await expect(page.locator(`.event-body .chip[value="${level}"]`)).toHaveAttribute('aria-pressed', 'true');
      await page.mouse.move(0, 0);
    },
  })),
  ...(['desktop', 'mobile'] as const).flatMap(viewport => ([false, true].map((confirm): Scenario => ({
    name: `replay-list${confirm ? '-confirm' : ''}-${viewport}`, preset: 'player', viewport, compare: 'ref',
    async run(page) {
      await openReplayListFixture(page, finishedReplays().slice(0, 1));
      await tick(page, 2);
      if (confirm) { await click(page, '#rp-more-0'); await click(page, '#rp-del-0'); }
    },
  })))),
  ...(['desktop', 'mobile'] as const).map((viewport): Scenario => ({
    name: `replay-rows-${viewport}`, preset: 'player', viewport, compare: 'ref',
    async run(page) {
      await openReplayListFixture(page, finishedReplays());
      await tick(page, 2);
    },
  })),
  ...(['desktop', 'mobile'] as const).map((viewport): Scenario => ({
    name: viewport === 'desktop' ? 'replay-viewer' : 'replay-viewer-mobile', preset: 'player', viewport, compare: 'ref',
    async run(page) {
      await openReplayFixture(page);
      await page.locator('#replay-toggle').click();
      await page.keyboard.press('Home');
      await page.keyboard.press('ArrowRight');
      await tick(page, 1);
    },
  })),
  ...(['desktop', 'mobile'] as const).map((viewport): Scenario => ({
    name: viewport === 'desktop' ? 'replay-viewer-hidden' : 'replay-viewer-hidden-mobile', preset: 'player', viewport, compare: 'ref',
    async run(page) {
      await openReplayFixture(page);
      await page.locator('#replay-toggle').click();
      await page.keyboard.press('Home');
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('KeyH');
      await tick(page, 1);
    },
  })),
  ...(['desktop', 'mobile'] as const).map((viewport): Scenario => ({
    // The attract match (#1240) at a fixed tick: past the countdown, mid-rally, no HUD.
    name: 'onboarding', preset: 'empty', viewport, compare: 'ref', run: async page => { await tick(page, 300); },
  })),
  ...([{ width: 844, height: 390 }, { width: 740, height: 360 }]).map((size): Scenario => ({
    name: `onboarding-start-${size.width}x${size.height}`, preset: 'empty', viewport: 'desktop', compare: 'ref',
    async run(page) { await setViewport(page, size); await tick(page, 300); },
  })),
  ...(['desktop', 'mobile'] as const).flatMap(viewport => (['profile', 'login', 'mail'] as const).map((view): Scenario => ({
    name: `onboarding-${view}`, preset: 'empty', viewport, compare: 'ref', cloud: true,
    async routes(context) {
      await context.route('**/api/account/login', route => route.fulfill({ status: 202, json: { status: 'sent' } }));
    },
    async run(page) {
      await page.click(view === 'profile' ? '#ob-new' : '#ob-login');
      if (view === 'profile') await tick(page, 20);   // past the 18-tick fade (ATTRACT_FADE_TICKS) from the attract match into the home scene
      if (view === 'mail') {
        await page.fill('#ob-email', 'a@b.test');
        await page.click('#ob-login-send');
        await expect(page.locator('#ob-mail')).toBeVisible();
      }
    },
  }))),
  ...(['desktop', 'mobile'] as const).flatMap((viewport): Scenario[] => [
    { name: `gold-wardrobe-${viewport}`, preset: 'wardrobeMetallic', viewport, compare: 'ref', run: async page => {
      await click(page, '#m-inv1'); await settleMenuScene(page); await pickTab(page, 'color'); await tick(page, 2);
    } },
    { name: `gold-match-${viewport}`, preset: 'metallicGold', viewport, compare: 'ref', run: async page => {
      await startMatch(page, 'bot'); await tick(page, 10);
      await page.evaluate(() => document.getElementById('ctrlhint')?.remove());   // the start hint is not this scenario's subject (#2645): canvas-countdown and canvas-play-2p show it
    } },
  ]),

  { name: 'main-menu-history', preset: 'playerHistory', viewport: 'desktop', compare: 'ref', run: settleMenuScene },
  { name: 'main-menu-history-mobile', preset: 'playerHistory', viewport: 'mobile', compare: 'ref', run: settleMenuScene },
  { name: 'main-menu', preset: 'player', viewport: 'desktop', compare: 'ref', run: settleMenuScene },
  // #3083: the signpost with its three boards, by day and in the light of the night.
  { name: 'main-menu-signpost', preset: 'playerSignpost', viewport: 'desktop', compare: 'ref', run: settleMenuScene },
  { name: 'main-menu-signpost-night', preset: 'playerSignpost', viewport: 'desktop', compare: 'ref', daytime: 'night', run: async page => {
    // The time of day is pinned after the boot and the menu's clock stands still here: coming back from the settings draws the light.
    await click(page, '#settings-button'); await page.keyboard.press('Escape');
    await expect(page.locator('#m-sign')).toHaveAttribute('style', /--sign-tint: ?rgba/);
    await page.evaluate(() => { (document.activeElement as HTMLElement).blur(); });
    await page.mouse.move(640, 300);   // off the settings button, whose tooltip would show
    await settleMenuScene(page);
  } },
  { name: 'main-menu-signed-in', preset: 'player', viewport: 'desktop', compare: 'ref', cloud: true, signedIn: true, run: settleMenuScene },
  { name: 'main-menu-signed-in-mobile', preset: 'player', viewport: 'mobile', compare: 'ref', cloud: true, signedIn: true, run: settleMenuScene },
  { name: 'main-menu-purist', preset: 'playerPurist', viewport: 'desktop', compare: 'ref', run: settleMenuScene },
  { name: 'stats-stats-purist', preset: 'playerPurist', viewport: 'desktop', compare: 'ref', run: (page) => openStats(page, 'stats', 'address') },
  { name: 'profile-settings-purist', preset: 'playerPurist', viewport: 'desktop', compare: 'ref', run: (page) => openProfileEditor(page) },
  { name: 'profile-account-purist', preset: 'playerPurist', viewport: 'desktop', compare: 'ref', cloud: true, run: openAccount },
  { name: 'main-menu-purist-mobile', preset: 'playerPurist', viewport: 'mobile', compare: 'ref', run: settleMenuScene },
  { name: 'stats-stats-purist-mobile', preset: 'playerPurist', viewport: 'mobile', compare: 'ref', run: (page) => openStats(page, 'stats', 'address') },
  // English (#150): browser language en-US, against its own reference images
  { name: 'main-menu-en', preset: 'player', viewport: 'desktop', compare: 'ref', locale: 'en-US', run: settleMenuScene },
  // The focus mark (magenta border, #2321) comes from the stylesheet's `.focus` helper: programmatic focus after a mouse click would not match :focus-visible.
  { name: 'settings-switch-focus', preset: 'player', viewport: 'desktop', compare: 'ref', run: async (page) => {
    await click(page, '#settings-button'); await tick(page, 2);
    await page.evaluate(() => document.querySelector('#c-purist .swt')!.classList.add('focus'));
  } },
  { name: 'settings-en', preset: 'player', viewport: 'desktop', compare: 'ref', locale: 'en-US', run: async (page) => { await click(page, '#settings-button'); await tick(page, 2); } },
  // The quest popup (#1128): one line per quest; open and partly done, with a credited quest, and the weekly tab.
  ...(['desktop', 'mobile'] as const).flatMap((viewport): Scenario[] => {
    const suffix = viewport === 'mobile' ? '-mobile' : '';
    return [
      { name: `quests-daily${suffix}`, preset: 'player', viewport, compare: 'ref', run: openQuests({ daily: ['partly', 'open', 'open'], weekly: [] }) },
      { name: `quests-daily-pending${suffix}`, preset: 'player', viewport, compare: 'ref', run: openSavingQuests },
      { name: `quests-daily-credited${suffix}`, preset: 'player', viewport, compare: 'ref', run: openQuests({ daily: ['credited', 'open', 'partly'], weekly: [] }) },
      { name: `quests-daily-claimable${suffix}`, preset: 'player', viewport, compare: 'ref', run: openQuests({ daily: ['claimable', 'credited', 'partly'], weekly: [] }) },
      { name: `quests-weekly${suffix}`, preset: 'player', viewport, compare: 'ref', run: openQuests({ daily: [], weekly: ['partly', 'credited'] }, 'weekly') },
    ];
  }),
  ...(['desktop', 'mobile'] as const).map((viewport): Scenario => ({
    name: 'stats-ach-glyphs', preset: 'player', viewport, compare: 'ref', run: async page => {
      // Reveal the hidden glyphs through saved achievement progress, using the same row renderer as players.
      await page.evaluate(() => {
        const key = 'bv.stats.prof0001', stats = JSON.parse(localStorage.getItem(key)!);
        stats.secret = { ...stats.secret, turtle: 1, post: 5, deadball: 1, zero: 1, credits: 1, polyglot: 1 };
        localStorage.setItem(key, JSON.stringify(stats));
      });
      await page.reload(); await waitForBuildBoot(page, 30_000);
      await page.evaluate(() => window.__wbDebug!.pinDaytime('noon'));
      await tick(page, 5); await openStats(page, 'ach');
      for (const id of ['turtle', 'post', 'deadball', 'zero', 'credits', 'polyglot']) {
        await expect(page.locator(`#pf-ach [data-ach="${id}"]`)).not.toHaveClass(/locked/);
      }
      await page.locator('#pf-ach [data-ach="polyglot"]').scrollIntoViewIfNeeded();
      await expectWholeTitles(page);
    },
  })),
  // #1406: a claim button on a normal tiered row (games at tier 2, unclaimed) and the open-claim badge on Goals.
  ...(['desktop', 'mobile'] as const).flatMap((viewport): Scenario[] => [
    { name: 'stats-ach-claim', preset: 'player', viewport, compare: 'ref', run: async page => {
      await withOpenClaims(page); await openStats(page, 'ach');
      await expect(page.locator('#pf-ach .achr[data-ach="games"] button.ach-claim')).toBeVisible();
      await expectWholeTitles(page);
    } },
    { name: 'main-menu-ach-badge', preset: 'player', viewport, compare: 'ref', run: async page => {
      await withOpenClaims(page);
      await expect(page.locator('#m-quests-badge')).toBeVisible();
      await settleMenuScene(page);
    } },
  ]),
  ...(['desktop', 'mobile'] as const).map((viewport): Scenario => ({
    name: 'stats-ach-no-gold', preset: 'playerAchievementRewards', viewport, compare: 'ref', cloud: true,
    routes: async context => {
      await stubApi(context, { session: KONTO_SESSION, rest: 503, answer: (route, path) => {
        if (path === '/api/v4/account/saves') return route.fulfill({ json: { device: { collection: achievementRewardDocs, revision: 3, linked: true }, account: { collection: achievementRewardDocs, revision: 3 }, economy: 'live' } });
        if (path === '/api/account/economy/p1') return route.fulfill({ json: { live: true, gold: 100, xp: 900, owned: [], revision: 1 } });
        // Server facts for the visible counted rows; it has not counted a rally yet, so that gold waits (#2937).
        if (path === '/api/account/achievements/p1') return route.fulfill({ json: { live: true, tiers: { wins: 1 }, payableTiers: { games: 4, wins: 4, points: 3, touches: 4, smashes: 4, smashgame: 3, rally: 4 } } });
        return undefined;
      } });
    },
    run: async page => {
      await expect(page.locator('#m-quests-badge')).toHaveText('1');
      await expect(page.locator('#m-quests-badge')).toBeVisible();
      await expect(page.locator('#m-quests')).toHaveAccessibleName(/1/);
      await openStats(page, 'ach');
      const wins = page.locator('#pf-ach [data-ach="wins"]'), rally = page.locator('#pf-ach [data-ach="rally"]');
      await expect(wins.locator('button.ach-claim')).toHaveAccessibleName(/20 Gold/);
      await expect(wins.locator('.ach-reward-pending')).toHaveText('Spiel weiter für das Gold');
      await expect(wins.locator('.ach-gold')).toContainText('+100');
      await expect(rally).not.toHaveClass(/locked/);
      await expect(rally.locator('.pips .on')).toHaveCount(2);
      await expect(rally.locator('.ach-reward-pending')).toHaveText('Schaff es noch einmal für das Gold');
      await expect(rally.locator('button')).toHaveCount(0);
      await expectWholeTitles(page);
    },
  })),
  { name: 'stats-ach-en', preset: 'player', viewport: 'desktop', compare: 'ref', locale: 'en-US', run: (page) => openStats(page, 'ach') },
  { ...setup('setup-bot-en', 'bot'), compare: 'ref', locale: 'en-US' },
  { name: 'mode-select', preset: 'player', viewport: 'desktop', compare: 'ref', query: SCENE_QUERY, run: async page => {
    await openModes(page);
    await page.mouse.move(0, 0);
  } },
  { ...setup('setup-bot', 'bot'), compare: 'ref' },
  { ...setup('setup-bot-custom', 'bot'), compare: 'ref', run: async page => {
    await openSetup(page, 'bot');
    await click(page, '#c-rules > :nth-child(2)');
    await tick(page, 2);
  } },
  { ...setup('setup-2p', '2p'), compare: 'ref' },
  // The input rows (Maus, WASD, arrows, Gamepad with the exclusive ones disabled) are in view at 1280x800 without
  // scrolling, so this is the plain two-player setup; declare it instead of keeping a second PNG.
  { ...setup('setup-2p-inputs', '2p'), compare: 'ref', sameAs: 'setup-2p' },
  { ...setup('setup-bots', 'bots'), compare: 'ref' },
  { ...setup('setup-tournament', 'tournament'), compare: 'ref' },
  // The Rules row on Custom (#1667): the pill line of the solo setup's Custom set stands in for Sets and Tempo.
  { ...setup('setup-tournament-custom', 'tournament'), compare: 'ref', run: async page => {
    await openSetup(page, 'tournament');
    await click(page, '#t-rules > :nth-child(2)');
    await tick(page, 2);
  } },
  {
    name: 'settings',
    preset: 'player',
    viewport: 'desktop',
    // new row „Puristen-Modus“ (#81)
    compare: 'ref',
    run: async (page) => {
      await click(page, '#settings-button');
      await tick(page, 2);
    },
  },
  { name: 'profile-settings', preset: 'player', viewport: 'desktop', compare: 'ref', run: (page) => openProfileEditor(page) },
  { name: 'profile-delete-open', preset: 'player', viewport: 'desktop', compare: 'ref', run: async (page) => {
    await openProfileEditor(page);
    await click(page, '#pf-del');
    await tick(page, 1);
  } },
  { name: 'profile-account', preset: 'player', viewport: 'desktop', compare: 'ref', cloud: true, run: openAccount },
  { name: 'profile-account-mobile', preset: 'player', viewport: 'mobile', compare: 'ref', cloud: true, run: openAccount },
  ...KONTO_STATES.flatMap((k): Scenario[] => (['desktop', 'mobile'] as const).map((viewport) => ({
    name: `profile-account-${k.name}${viewport === 'mobile' ? '-mobile' : ''}`, preset: k.preset, viewport, compare: 'ref', cloud: true,
    ...(k.api ? { routes: kontoApi(k.api) } : {}), run: k.run,
  }))),
  // The Konto states at the compact landscape size; the mobile scenarios above are the portrait size.
  ...KONTO_STATES.map((k): Scenario => ({
    name: `profile-account-${k.name}-compact`, preset: k.preset, viewport: 'desktop', compare: 'ref', cloud: true,
    ...(k.api ? { routes: kontoApi(k.api) } : {}), run: async (page) => {
      await k.run(page);
      await resizeTo(page, 'compact');
      // At 390px the deletion box sits below the fold of the modal: scroll it into view, or the reference shows only the status card.
      if (k.name.startsWith('delete-')) await showDeletionBox(page);
    },
  })),
  // The editor shows only the active profile, also on a device with several.
  { name: 'profile-settings-multi', preset: 'twoProfiles', viewport: 'desktop', compare: 'ref', run: (page) => openProfileEditor(page) },
  { name: 'profile-settings-multi-compact', preset: 'twoProfiles', viewport: 'desktop', compare: 'ref', run: async (page) => { await openProfileEditor(page); await resizeTo(page, 'compact'); } },
  { name: 'profile-settings-multi-mobile', preset: 'twoProfiles', viewport: 'mobile', compare: 'ref', run: (page) => openProfileEditor(page) },
  // The profile menu of the home screen (#2888) and the two windows that open from its first and its "New profile" row.
  ...(['desktop', 'mobile'] as const).flatMap((viewport): Scenario[] => {
    const size = viewport === 'mobile' ? '-mobile' : '';
    return [
      { name: `profile-menu${size}`, preset: 'twoProfilesAccount', viewport, compare: 'ref', cloud: true, routes: kontoApi('two-profiles'), run: async (page) => {
        await expect(page.locator('#m-profile1')).toHaveClass(/account-synced/);
        await openProfileMenu(page);
      } },
      { name: `profile-menu-guest${size}`, preset: 'player', viewport, compare: 'ref', cloud: true, run: async (page) => {
        await expect(page.locator('#m-profile1')).toHaveClass(/account-signed-out/);
        await openProfileMenu(page);
      } },
      { name: `own-profile${size}`, preset: 'playerPlayed', viewport, compare: 'ref', run: async (page) => {
        await openProfileMenu(page);
        await click(page, '#pm-me');
        await tick(page, 2);
        await expect(page.locator('#me-body canvas').first()).toBeAttached();
        await expect(page.locator('#me-body canvas:not([data-ready])')).toHaveCount(0);
      } },
      { name: `new-profile${size}`, preset: 'player', viewport, compare: 'ref', run: async (page) => {
        await openProfileMenu(page);
        await click(page, '#pm-new');
        await tick(page, 2);
        await expect(page.locator('#m-newprofile canvas').first()).toBeAttached();
        await expect(page.locator('#m-newprofile canvas:not([data-ready])')).toHaveCount(0);
      } },
    ];
  }),
  // The account badge of the profile pill in the main menu: a guest's dot and a session's tick, at all three sizes.
  ...([false, true] as const).flatMap((signedIn): Scenario[] => (['desktop', 'compact', 'portrait'] as const).map((layout): Scenario => ({
    name: `main-menu-pill-${signedIn ? 'signed-in' : 'guest'}-${layout}`, preset: 'player', viewport: 'desktop', compare: 'ref', cloud: true, signedIn,
    // The signed-in desktop size is the plain signed-in menu; declare it instead of keeping a second PNG. A guest's menu on this build
    // carries the Friends tile (#2542), so it is no longer the plain `main-menu` (no accounts) and keeps its own PNG.
    ...(layout === 'desktop' && signedIn ? { sameAs: 'main-menu-signed-in' } : {}),
    // The harness has no device cloud; its failure toast is not the subject of these scenarios.
    run: async (page) => { await page.addStyleTag({ content: '#toast{visibility:hidden}' }); if (layout !== 'desktop') await resizeTo(page, layout); await settleMenuScene(page); },
  }))),
  // 'ach' overflowed 800px and was clipped; now fits (#55)
  ...(['stats', 'ach'] as const).map((tab): Scenario => ({ name: `stats-${tab}`, preset: tab === 'stats' ? 'playerPlayed' : 'player', viewport: 'desktop', compare: 'ref', run: (page) => openStats(page, tab) })),
  // The player overlay and the stats screen at the compact landscape and portrait sizes of the header scenarios.
  ...(['compact', 'portrait'] as const).flatMap((layout): Scenario[] => [
    { name: `profile-settings-${layout}`, preset: 'player', viewport: 'desktop', compare: 'ref', run: async (page) => { await openProfileEditor(page); await resizeTo(page, layout); } },
    { name: `profile-account-${layout}`, preset: 'player', viewport: 'desktop', compare: 'ref', cloud: true, run: async (page) => { await openAccount(page); await resizeTo(page, layout); } },
    { name: `stats-stats-${layout}`, preset: 'playerPlayed', viewport: 'desktop', compare: 'ref', run: async (page) => { await openStats(page, 'stats'); await resizeTo(page, layout); } },
    { name: `stats-ach-${layout}`, preset: 'player', viewport: 'desktop', compare: 'ref', run: async (page) => { await openStats(page, 'ach'); await resizeTo(page, layout); } },
  ]),
  ...(['desktop', 'mobile'] as const).map((viewport): Scenario => ({
    name: 'credits',
    preset: 'player',
    viewport,
    compare: 'ref',
    run: async (page) => {
      await click(page, '#settings-button'); await tick(page, 2);
      await click(page, '#settings-credits');   // the credits live in the settings (#1233)
      await tick(page, 2);
    },
  })),
  // The career (#1725) from its play-screen entry, in the middle of league 2: beaten rows with Play again, the sun row with
  // Play, locked rows, the bosses with their rules. The step is seeded in the live stats, as the settlement would leave it.
  ...(['desktop', 'mobile'] as const).map((viewport): Scenario => ({
    name: 'career',
    preset: 'player',
    viewport,
    compare: 'ref',
    query: '?wbdebug=1',
    run: async (page) => {
      await page.evaluate(() => { const S = window.__wbDebug!.session(); S.stats[S.profile!.id]!.careerStep = 7; });
      await openModes(page);
      await pressTile(page, '#mode-career');
      await settleScene(page);
    },
  })),
  { name: 'not-found', preset: 'player', viewport: 'desktop', compare: 'ref', run: async (page) => { await page.evaluate(() => { location.hash = '#/foo'; }); await expect(page.locator('#m-notfound')).toBeVisible(); await tick(page, 2); } },
  { name: 'news-overlay', preset: 'player', viewport: 'desktop', compare: 'ref', run: async (page) => { await click(page, '#m-news-icon'); for (let i = 1; i < NEWS.length; i++) await click(page, '#m-news-prev'); await tick(page, 2); } },   // the first panel card is the newest post; the older posts are reached by stepping back to the oldest
  {
    name: 'inventory-balls',
    preset: 'wardrobeDonut',
    viewport: 'desktop',
    compare: 'ref',
    run: async (page) => { await click(page, '#m-inv1'); await settleMenuScene(page); await pickTab(page, 'ball'); await tick(page, 2); },
  },
  {
    name: 'play-ball-donut',
    preset: 'playerDonut',
    viewport: 'desktop',
    compare: 'ref',
    run: async (page) => {
      await startMatch(page, 'bot');
      await page.evaluate(() => document.getElementById('ctrlhint')?.remove());   // the start hint is not this scenario's subject (#2645): canvas-countdown and canvas-play-2p show it
      await tick(page, 30);
    },
  },
  {
    name: 'pause',
    preset: 'player',
    viewport: 'desktop',
    compare: 'ref',
    run: async (page) => {
      await startMatch(page, 'bot');
      await tick(page, 30);
      await page.keyboard.press('Escape');
      await tick(page, 2);
    },
  },
  // #1425: the online end after a ranked match, signed in: Nochmal Ranked in place of the locked Rematch.
  ...(['desktop', 'mobile'] as const).map((viewport): Scenario => ({
    name: viewport === 'desktop' ? 'online-end-ranked' : 'online-end-ranked-mobile', preset: 'player', viewport, compare: 'ref', cloud: true, signedIn: true,
    run: async (page) => {
      await startMatch(page, 'bot');
      await tick(page, 240);   // past the countdown and the control hints
      await page.evaluate(policy => {
        const S = window.__wbDebug!.session();
        S.match.phase = 'over'; S.match.sets = [1, 0]; S.match.setScores = [[15, 9]]; S.match.score = [15, 9];
        S.online.cosmetics[0].name = 'Ann'; S.online.cosmetics[1].name = 'Ben';
        S.hud.zoomFx = null; S.hud.scoreFx = null;   // no serve banner over the end screen
        S.mode = 'online'; S.online.side = 0; S.online.phase = 'ended'; S.online.endReason = 'over'; S.online.connectionAlive = true;
        S.online.conn.policy = policy;
        window.__tick(2);
      }, RANKED);
      await page.waitForFunction(() => document.querySelector<HTMLButtonElement>('#oe-rematch')?.disabled === false);
      await finishAnimations(page);
      await tick(page, 2);
    },
  })),
  {
    name: 'tournament-overlay',
    preset: 'tournament',
    viewport: 'desktop',
    compare: 'ref',
    run: async (page) => {
      await openSetup(page, 'tournament');
      await click(page, '#t-start');
      await tick(page, 10);
    },
  },
  {
    name: 'tournament-overlay-mobile', preset: 'tournament', viewport: 'mobile', compare: 'ref',
    run: async page => {
      await openSetup(page, 'tournament');
      await click(page, '#t-start');
      await tick(page, 10);
      const bracket = page.locator('#t-bracket .bracket').first();
      await bracket.scrollIntoViewIfNeeded();
      await bracket.evaluate(el => { el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2; });
      await tick(page, 2);
    },
  },
  ...(['desktop', 'mobile'] as const).map((viewport): Scenario => ({
    name: viewport === 'desktop' ? 'tournament-podium' : 'tournament-podium-mobile', preset: 'tournamentPodium', viewport, compare: 'ref',
    run: async page => {
      await openSetup(page, 'tournament');
      await click(page, '#t-start');
      await tick(page, 10);
      await page.evaluate(() => window.__wbDebug!.finishTournament());
      // A settings round trip shows the overlay again, now in its finished stage.
      await click(page, '#settings-button');
      await click(page, '#m-settings-back');
      await page.locator('.pod-figure[data-ready]').nth(2).waitFor();
      await finishAnimations(page);
      await tick(page, 2);
    },
  })),
  {
    name: 'canvas-menu-idle',
    preset: 'player',
    viewport: 'desktop',
    compare: 'ref',
    run: (page) => tick(page, 120),
  },
  {
    name: 'canvas-countdown',
    preset: 'player',
    viewport: 'desktop',
    compare: 'ref',
    run: async (page) => {
      await startMatch(page, 'bot');
      await tick(page, 20);
    },
  },
  {
    name: 'canvas-play-2p',
    preset: 'twoPlayers',
    viewport: 'desktop',
    compare: 'ref',
    run: async (page) => {
      await startMatch(page, '2p');
      await tick(page, 100);
      await page.keyboard.down('ArrowRight');
      await tick(page, 30);
      await page.keyboard.up('ArrowRight');
      await tick(page, 100);
    },
  },
  // Fixed-tick impacts: use the real local simulation and the production frame/renderer.
  ...(['wall', 'ground', 'net', 'player', 'smash', 'smash-reduced', 'smash-mobile'] as const).map((contact): Scenario => ({
    name: `impact-${contact}`, preset: 'twoPlayers', viewport: contact === 'smash-mobile' ? 'mobile' : 'desktop', compare: 'ref', query: '?wbdebug=1',
    run: async page => {
      if (contact === 'smash-reduced') await page.emulateMedia({ reducedMotion: 'reduce' });
      await startMatch(page, '2p'); await tick(page, 100);
      await page.evaluate(() => document.getElementById('ctrlhint')?.remove());   // the start hint is not this scenario's subject (#2645): canvas-countdown and canvas-play-2p show it
      const toolbar = await page.locator('#menubtn').boundingBox();
      const result = await page.evaluate(kind => {
        const S = window.__wbDebug!.session(), m = S.match;
        m.phase = 'play'; m.hitStop = 0; m.timer = 100;
        S.ballBySide = ['ball:logo', 'ball:logo'];
        S.hud.zoomFx = null; S.hud.scoreFx = null;
        for (const [i, b] of m.blobs.entries()) Object.assign(b, { x: i ? 600 : 200, y: 500, vx: 0, vy: 0, cd: 0 });
        Object.assign(m.ball, { x: 200, y: 180, vx: 0, vy: 0, ang: .7, grounded: false });
        if (kind === 'wall') Object.assign(m.ball, { x: 29, vx: -20 });
        else if (kind === 'ground') Object.assign(m.ball, { x: 680, y: 471, vy: 18 });
        else if (kind === 'net') Object.assign(m.ball, { x: 360, y: 350, vx: 20 });
        else if (kind === 'player') Object.assign(m.ball, { x: 200, y: 380, vx: 1, vy: 3 });
        else {
          Object.assign(m.blobs[0], { y: 350, vy: -12 });
          Object.assign(m.ball, { x: 210, y: 225, vx: 1, vy: 3 });
        }
        m.trail = [{ x: m.ball.x - m.ball.vx * 3, y: m.ball.y - 20 }, { x: m.ball.x - m.ball.vx * 2, y: m.ball.y - 10 }, { x: m.ball.x, y: m.ball.y }];
        const smashes = m.stats.smashes[0];
        window.__tick(1);
        // Isolate contact motion from the existing random score pulse and point quip.
        S.hud.scoreFx = null; S.hud.zoomFx = null; window.__wbDebug!.paintScene();
        return { smashes: m.stats.smashes[0] - smashes, hitStop: m.hitStop };
      }, contact);
      if (contact.startsWith('smash')) { expect(result.smashes).toBe(1); expect(result.hitStop).toBe(3); }
      else expect(result.smashes).toBe(0);
      expect(await page.locator('#menubtn').boundingBox()).toEqual(toolbar);
      // A repaint cannot advance either effect or consume cosmetic random state.
      const first = await page.locator('#c').evaluate(el => (el as HTMLCanvasElement).toDataURL());
      await page.evaluate(() => window.__wbDebug!.paintScene());
      const second = await page.locator('#c').evaluate(el => (el as HTMLCanvasElement).toDataURL());
      expect(second === first, 'contact pixels stay identical on a same-tick repaint').toBe(true);
    },
  })),
  // Loose parts (#2302): two dressed characters jump toward each other; the hair, cloth, pendants and hat tips trail behind mid-jump.
  {
    name: 'loose-parts-mid-jump', preset: 'twoPlayers', viewport: 'desktop', compare: 'ref', query: '?wbdebug=1',
    run: async (page) => {
      await startMatch(page, '2p');
      await tick(page, 100);
      await page.evaluate(() => {
        document.getElementById('ctrlhint')?.remove();
        window.__wbDebug!.setSkins([{ id: 'bumps', parts: ['pigtails', 'scarf', 'herocape'] }, { id: 'plain', parts: ['elfhat', 'goldmedal', 'vampirecape'] }]);
        const m = window.__wbDebug!.session().match;
        m.phase = 'play'; m.hitStop = 0; m.timer = 100;
        Object.assign(m.ball, { x: 400, y: 120, vx: 0, vy: 0 });
      });
      for (const k of ['KeyD', 'KeyW', 'ArrowLeft', 'ArrowUp']) await page.keyboard.down(k);
      await tick(page, 12);
      for (const k of ['KeyD', 'KeyW', 'ArrowLeft', 'ArrowUp']) await page.keyboard.up(k);
      await page.evaluate(() => { const S = window.__wbDebug!.session(); S.hud.scoreFx = null; S.hud.zoomFx = null; window.__wbDebug!.paintScene(); });
    },
  },
  // Emoji reactions (#769): the open wheel aimed at a slot, and the bubble above the sender after the release
  {
    name: 'reaction-wheel', preset: 'twoPlayers', viewport: 'desktop', compare: 'ref',
    run: async (page) => {
      await startMatch(page, '2p');
      await tick(page, 100);
      await page.evaluate(() => document.getElementById('ctrlhint')?.remove());
      await page.keyboard.down('KeyQ'); await page.keyboard.down('KeyW'); await page.keyboard.down('KeyD');
      await tick(page, 2);
    },
  },
  {
    name: 'reaction-bubble', preset: 'twoPlayers', viewport: 'desktop', compare: 'ref',
    run: async (page) => {
      await startMatch(page, '2p');
      await tick(page, 100);
      await page.evaluate(() => document.getElementById('ctrlhint')?.remove());
      await page.keyboard.down('KeyQ'); await page.keyboard.down('KeyW'); await page.keyboard.down('KeyD');
      await tick(page, 2);
      await page.keyboard.up('KeyQ'); await page.keyboard.up('KeyW'); await page.keyboard.up('KeyD');
      await tick(page, 20);
    },
  },
  {
    name: 'reaction-wheel-mobile', preset: 'player', viewport: 'mobile', compare: 'ref',
    run: async (page) => {
      await startMatch(page, 'bot');
      await tick(page, 100);
      await page.evaluate(() => document.getElementById('ctrlhint')?.remove());
      await click(page, '#react-btn');
      await tick(page, 2);
    },
  },
  {
    name: 'reaction-bubble-mobile', preset: 'player', viewport: 'mobile', compare: 'ref',
    run: async (page) => {
      await startMatch(page, 'bot');
      await tick(page, 100);
      await page.evaluate(() => document.getElementById('ctrlhint')?.remove());
      await click(page, '#react-btn');
      await tick(page, 2);
      await click(page, '.reaction-wheel:not([hidden]) .reaction-slot[data-slot="1"]');
      await tick(page, 20);
    },
  },
  // Times of day (issue #166): shadows, sun position, night mode with moon and stars
  ...(['dawn', 'dusk', 'night', 'deepnight'] as const).map((daytime): Scenario => ({
    name: `canvas-play-${daytime}`, preset: 'twoPlayersScenery', viewport: 'desktop', compare: 'ref', daytime,
    run: async (page) => {
      await startMatch(page, '2p');
      await tick(page, 100);
      await page.evaluate(() => document.getElementById('ctrlhint')?.remove());
      await tick(page, 1);
    },
  })),
  {
    name: 'canvas-play-season-pumpkins', preset: 'twoPlayersGimmicks', viewport: 'desktop', compare: 'ref', season: 'halloween',
    run: async (page) => {
      await startMatch(page, '2p');
      await tick(page, 100);
      await page.evaluate(() => {
        window.__wbDebug!.spawnGimmick('pumpkins', 570);
        document.getElementById('ctrlhint')?.remove();
      });
      await tick(page, 20);
    },
  },
  ...([
    ['fireworks', 'newYear', 'night'],
    ['heartBirds', 'valentine', 'noon'],
    ['rainbow', 'stPatrick', 'noon'],
    ['fireflies', 'midsummer', 'night'],
    ['santa', 'christmas', 'noon'],
    ['partyCrab', 'newYear', 'noon'],
    ['bunny', 'easter', 'noon'],
    ['snowman', 'winter', 'noon'],
  ] as const).map(([type, season, daytime]): Scenario => ({
    name: `canvas-play-season-${type}`, preset: 'twoPlayersGimmicks', viewport: 'desktop', compare: 'ref', season, daytime,
    run: async (page) => {
      await startMatch(page, '2p');
      await tick(page, 100);
      await page.evaluate((type) => {
        const api = window.__wbDebug!;
        api.spawnGimmick(type, type === 'santa' ? 650 : 500);
        const gimmicks = api.gimmicks();
        // Show the fully visible vignette rather than its brief entrance fade.
        gimmicks.find(g => g.type === type)!.t = 160;
        api.setGimmicks(gimmicks);
        document.getElementById('ctrlhint')?.remove();
      }, type);
      await tick(page, 20);
    },
  })),
  {
    name: 'canvas-play-season-christmas-mobile', preset: 'twoPlayersGimmicks', viewport: 'mobile', compare: 'ref', season: 'christmas',
    run: async (page) => {
      await startMatch(page, '2p');
      await tick(page, 100);
      await page.evaluate(() => {
        window.__wbDebug!.spawnGimmick('santa', 650);
        window.__wbDebug!.spawnGimmick('snowman', 550);
        document.getElementById('ctrlhint')?.remove();
      });
      await tick(page, 20);
      const { view, gimmicks } = await page.evaluate(() => ({ view: window.__wbDebug!.sceneView(), gimmicks: window.__wbDebug!.gimmicks() }));
      // Conservative painted bounds include reindeer, antlers, hat and snowman's arms.
      for (const [type, halfWidth, top, bottom] of [['santa', 103, -39, 15], ['snowman', 32, -54, 8]] as const) {
        const g = gimmicks.find(g => g.type === type)!;
        expect(g).toBeDefined();
        expect(g.x - halfWidth).toBeGreaterThanOrEqual(view.x0);
        expect(g.x + halfWidth).toBeLessThanOrEqual(view.x1);
        expect(g.y + top).toBeGreaterThanOrEqual(type === 'santa' ? 50 : 520);
        expect(g.y + bottom).toBeLessThanOrEqual(type === 'santa' ? 260 : 600);
      }
    },
  },
  ...(['desktop', 'mobile'] as const).flatMap(viewport => ['walking', 'retracting', 'hidden', 'peeking', 'resumed'].map((state): Scenario => ({
    name: `beach-hermit-${state}-${viewport}`, preset: 'twoPlayersGimmicks', viewport, compare: 'ref',
    run: async page => {
      await startMatch(page, '2p'); await tick(page, 100);
      await page.evaluate(state => {
        window.__wbDebug!.setGimmicks([{ type: 'hermitCrab', x: 470, y: 565, t: 100, dir: state === 'resumed' ? -1 : 1, done: false, v: .22,
          hiding: state === 'retracting' ? 6 : state === 'hidden' ? 40 : state === 'peeking' ? 140 : 0 }]);
        document.getElementById('ctrlhint')?.remove();
      }, state);
    },
  }))),
  ...(['desktop', 'mobile'] as const).flatMap(viewport => [
    'closed', 'opening', 'open', 'pearl', 'closing',
  ].map((state): Scenario => ({
    name: `beach-clam-${state}-${viewport}`, preset: 'twoPlayersGimmicks', viewport, compare: 'ref',
    run: async page => {
      await startMatch(page, '2p'); await tick(page, 100);
      await page.evaluate(state => {
        window.__wbDebug!.setGimmicks([{ type: 'clam', x: 470, y: 565, t: 100, dir: 1, done: false,
          opening: state === 'closed' ? 0 : state === 'opening' ? 8 : state === 'closing' ? 144 : 40, pearl: state === 'pearl' }]);
        document.getElementById('ctrlhint')?.remove();
      }, state);
    },
  }))),
  ...(['desktop', 'mobile'] as const).flatMap(viewport => ['resting', 'turning', 'settled'].map((state): Scenario => ({
    name: `beach-starfish-${state}-${viewport}`, preset: 'twoPlayersGimmicks', viewport, compare: 'ref',
    run: async page => {
      await startMatch(page, '2p'); await tick(page, 100);
      await page.evaluate(state => {
        window.__wbDebug!.setGimmicks([{ type: 'starfish', x: 470, y: 565, t: 100, dir: 1, done: false,
          angle: state === 'settled' ? Math.PI / 2 : 0, turn: state === 'turning' ? 41 : 0 }]);
        document.getElementById('ctrlhint')?.remove();
      }, state);
    },
  }))),
  ...(['desktop', 'mobile'] as const).flatMap(viewport => [true, false].map((enabled): Scenario => ({
    name: `beach-${enabled ? 'shells' : 'gimmicks-off'}-${viewport}`, preset: enabled ? 'twoPlayersGimmicks' : 'twoPlayersScenery', viewport, compare: 'ref',
    run: async page => {
      await startMatch(page, '2p'); await tick(page, 100);
      await page.evaluate(() => { window.__wbDebug!.setGimmicks([]); document.getElementById('ctrlhint')?.remove(); });
    },
  }))),
  {
    name: 'canvas-play-seal-awake-walk', preset: 'twoPlayersGimmicks', viewport: 'desktop', compare: 'ref',
    run: async (page) => {
      await startMatch(page, '2p');
      await tick(page, 100);
      await page.evaluate(() => {
        window.__wbDebug!.setGimmicks([
          { type: 'seal', dir: 1, t: 2400, x: 200, y: 580, snort: 0, done: false },
          { type: 'seal', dir: -1, t: 2400, x: 600, y: 580, snort: 0, done: false },
        ]);
        document.getElementById('ctrlhint')?.remove();
      });
      await tick(page, 20);
      const seals = await page.evaluate(() => window.__wbDebug!.gimmicks());
      expect(seals).toHaveLength(2);
      expect(seals[0]!.t).toBeGreaterThan(2400);
      expect(seals[0]!.x).toBeGreaterThan(200);
      expect(seals[1]!.x).toBeLessThan(600);
    },
  },
  ...(['desktop', 'mobile'] as const).flatMap(viewport => [false, true].map((scared): Scenario => ({
    name: `canvas-play-crabs-${scared ? 'scared' : 'normal'}-${viewport}`,
    preset: 'twoPlayersGimmicks', viewport, compare: 'ref',
    run: async page => {
      await startMatch(page, '2p'); await tick(page, 100);
      await page.evaluate(scared => {
        const api = window.__wbDebug!, view = api.sceneView();
        api.setGimmicks((['red', 'blue', 'purple', 'olive', 'gold'] as const).map((variant, i) => ({
          type: 'crab', variant, dir: 1, t: 40, x: view.x0 + (i + .5) * (view.x1 - view.x0) / 5,
          y: 570, v: 1.5, done: false, scare: scared ? 90 : 0,
        })));
        document.getElementById('ctrlhint')?.remove();
        api.paintScene();
      }, scared);
    },
  }))),
  ...(['desktop', 'mobile'] as const).flatMap(viewport => (['noon', 'night'] as const).map((daytime): Scenario => ({
    name: `canvas-play-jellyfish-${daytime}-${viewport}`, preset: 'twoPlayersGimmicks', viewport, compare: 'ref', daytime,
    run: async page => {
      await startMatch(page, '2p'); await tick(page, 100);
      await page.evaluate(night => {
        const api = window.__wbDebug!, view = api.sceneView();
        api.setGimmicks([{ type: 'jellyfish', x: (view.x0 + view.x1) / 2 + 45, y: 451, dir: 1, t: 120, v: .12, night, done: false }]);
        document.getElementById('ctrlhint')?.remove(); api.paintScene();
      }, daytime === 'night');
    },
  }))),
  ...(['desktop', 'mobile'] as const).flatMap(viewport => ([['rising', 30], ['waving', 120], ['sinking', 270], ['tapped', 120]] as const).map(([state, t]): Scenario => ({
    name: `canvas-play-octopus-${state}-${viewport}`, preset: 'twoPlayersGimmicks', viewport, compare: 'ref',
    run: async page => {
      await startMatch(page, '2p'); await tick(page, 100);
      await page.evaluate(({ state, t }) => {
        const api = window.__wbDebug!, view = api.sceneView();
        api.setGimmicks([{ type: 'octopus', x: (view.x0 + view.x1) / 2 + 45, y: 460, dir: 1, t, done: false, ...(state === 'tapped' ? { sink: 12 } : {}) }]);
        document.getElementById('ctrlhint')?.remove(); api.paintScene();
      }, { state, t });
    },
  }))),
  // Night gimmicks (issue #167): bats in the sky, hedgehog on the sand
  {
    name: 'canvas-play-night-gimmicks', preset: 'twoPlayersGimmicks', viewport: 'desktop', compare: 'ref', daytime: 'night',
    run: async (page) => {
      await startMatch(page, '2p');
      await tick(page, 100);
      await page.evaluate(() => { window.__wbDebug!.spawnGimmick('bats', 400); window.__wbDebug!.spawnGimmick('hedgehog', 560); });
      await tick(page, 20);
      await page.evaluate(() => document.getElementById('ctrlhint')?.remove());
      await tick(page, 1);
    },
  },
  {
    // English (#150): HUD overlays on the canvas (kick-off, name tags, hints) with the longer English words
    name: 'canvas-play-2p-en', preset: 'twoPlayers', viewport: 'desktop', compare: 'ref', locale: 'en-US',
    run: async (page) => {
      await startMatch(page, '2p');
      await tick(page, 100);
    },
  },
  {
    // #2645: in a portrait window the two legends start under the court, clear of the wobbles, the serve ball and the score.
    name: 'canvas-hint-2p-mobile', preset: 'twoPlayers', viewport: 'mobile', compare: 'ref',
    run: async (page) => {
      await startMatch(page, '2p');
      await tick(page, 100);
    },
  },
  {
    name: 'game-over-en', preset: 'twoPlayers', viewport: 'desktop', compare: 'ref', query: '?wbdebug=1', locale: 'en-US',
    run: async (page) => {
      await reachGameOverWithQuestNotice(page);
      await page.mouse.click(200, 200);
      await tick(page, 100);
      await finishAnimations(page);
      await expect(page.locator('#toast .toast-item .tt')).toHaveText([QUEST_READY_NOTICE]);
    },
  },
  ...(['desktop', 'mobile'] as const).flatMap((viewport): Scenario[] => {
    const sfx = viewport === 'mobile' ? '-mobile' : '';
    return [{
      name: `game-over${sfx}`, preset: 'twoPlayers', viewport, compare: 'ref', query: '?wbdebug=1',
      run: async (page) => {
        await reachGameOverWithQuestNotice(page);
        // AC-4: a tap on the canvas outside the buttons starts nothing; the overlay stays
        await page.mouse.click(200, 200);
        await tick(page, 2);
        await expectShown(page, '#gameover');
        await tick(page, 100);
        await finishAnimations(page);
        await expect(page.locator('#toast .toast-item .tt')).toHaveText([QUEST_READY_NOTICE]);
        await expectAwardsClearOfButtons(page);
      },
    }];
  }),
  {
    name: 'game-over-mobile-2p', preset: 'twoProfiles', viewport: 'mobile', compare: 'ref', query: '?wbdebug=1',
    run: async (page) => {
      // Stop on the winning frame: a 100-frame batch can fire the 600 ms achievement timer before
      // the quest save and the result overlay's toast-limit observer get a turn. Keep the clock
      // frozen until the real saved quest notice is shown, so it owns the single result slot.
      await reachGameOver(page, 1);
      const questToast = page.locator('#toast .toast-item .tt');
      const ready = /^Quest (geschafft: 10 Gold abholen|complete: claim 10 gold)$/;
      await expect(questToast).toHaveText([ready]);
      await page.mouse.click(200, 200);   // mouse away from the buttons: otherwise the hover state depends on the click on 'Spielen'
      await tick(page, 2);
      await expectShown(page, '#gameover');
      // The tap fades the hint out via inline opacity; without a tap (e.g. after reload) the overlay must hide it itself
      await page.evaluate(() => { document.getElementById('help')!.style.opacity = ''; });
      if (await page.locator('#help').evaluate(e => getComputedStyle(e).visibility) !== 'hidden') throw new Error('#help is visible on the game-over screen');
      await tick(page, 100);
      await finishAnimations(page);
      await expect(questToast).toHaveText([ready]);
      await expectAwardsClearOfButtons(page);
    },
  },
  {
    // #152: two-line names push the point hint down
    name: 'play-hud-long-names', preset: 'twoLongNames', viewport: 'desktop', compare: 'ref', query: '?wbdebug=1',
    run: async (page) => {
      await startMatch(page, '2p');
      await page.evaluate(() => document.getElementById('ctrlhint')?.remove());   // the start hint is not this scenario's subject (#2645): canvas-countdown and canvas-play-2p show it
      await tick(page, 100);
      await page.evaluate(() => window.__wbDebug!.showReason('Ball auf der Seite von Alexandra Beispiel'));
      await tick(page, 2);
    },
  },
  {
    name: 'pause-over', preset: 'twoPlayers', viewport: 'desktop', compare: 'ref', query: '?wbdebug=1',
    run: async (page) => {
      // Stop at the winning tick, so settling the pulse cannot overshoot into achievement toasts. The quest notice comes in real time.
      await reachGameOverWithQuestNotice(page);
      // It also slides in on real time. The pause moves and scales it: opened during the slide, the notice's lower border can stay one
      // pixel row off (352 pixels, #2799). Let the slide end first.
      await expect.poll(() => page.locator('#toast').evaluate(el => el.getAnimations().length), { message: 'the quest notice has slid in' }).toBe(0);
      // The final point still shakes via the independent cosmetic RNG. Capture its settled frame.
      await tick(page, SCORE_FX_FRAMES);
      await page.locator('#menubtn').click();
      await tick(page, 2);
      await page.locator('#p-main').waitFor();
    },
  },
  ...(['desktop', 'mobile'] as const).flatMap((viewport): Scenario[] => {
    const sfx = viewport === 'mobile' ? '-mobile' : '';
    const base = { preset: 'twoPlayers', viewport, compare: 'ref', query: '?wbdebug=1' } as const;
    return [
      {
        ...base, name: `wobble-faces${sfx}`,
        run: async (page) => {
          await startMatch(page, '2p');
          await tick(page, 100);
          await page.evaluate(() => document.getElementById('ctrlhint')?.remove());   // hint overlay covers the heads
          await page.evaluate(() => window.__wbDebug!.setFaces(['smash', 'lost']));
          await tick(page, 1);
        },
      },
      {
        ...base, name: `wobble-monocle${sfx}`,
        run: async (page) => {
          await startMatch(page, '2p');
          await tick(page, 100);
          await page.evaluate(() => document.getElementById('ctrlhint')?.remove());
          await page.evaluate(() => {
            window.__wbDebug!.setSkins([{ id: 'bumps', parts: ['cyclops', 'monocle'] }, { id: 'plain', parts: ['roundeyes', 'monocle:silber', 'leatherbelt'] }]);
            window.__wbDebug!.setFaces(['neutral', 'neutral']);
          });
          await tick(page, 1);
        },
      },
      {
        ...base, name: `wobble-freckles${sfx}`,
        run: async (page) => {
          await startMatch(page, '2p');
          await tick(page, 100);
          await page.evaluate(() => document.getElementById('ctrlhint')?.remove());
          await page.evaluate(() => {
            window.__wbDebug!.setSkins([{ id: 'bumps', parts: ['freckles'] }, { id: 'plain', parts: ['freckles'] }]);
            window.__wbDebug!.setFaces(['neutral', 'neutral']);
          });
          await tick(page, 1);
        },
      },
      {
        ...base, name: `wobble-skins${sfx}`,
        run: async (page) => {
          await startMatch(page, '2p');
          await tick(page, 100);
          await page.evaluate(() => document.getElementById('ctrlhint')?.remove());
          await page.evaluate(() => {
            window.__wbDebug!.setSkins([{ id: 'bumps', parts: ['headband', 'sunglasses'] }, { id: 'plain', parts: ['cap', 'lei'] }]);
            window.__wbDebug!.setFaces(['cheer', 'jump']);
          });
          await tick(page, 1);
        },
      },
      {
        ...base, name: `wobble-tints${sfx}`,
        run: async (page) => {
          await startMatch(page, '2p');
          await tick(page, 100);
          await page.evaluate(() => document.getElementById('ctrlhint')?.remove());
          await page.evaluate(() => {
            window.__wbDebug!.setSkins([{ id: 'bumps', parts: ['headband:gelb', 'sunglasses:rosa'] }, { id: 'plain', parts: ['cap:rot', 'lei:lila'] }]);
            window.__wbDebug!.setFaces(['cheer', 'jump']);
          });
          await tick(page, 1);
        },
      },
      {
        ...base, name: `wobble-hats${sfx}`,
        run: async (page) => {
          await startMatch(page, '2p');
          await tick(page, 100);
          await page.evaluate(() => document.getElementById('ctrlhint')?.remove());
          await page.evaluate(() => {
            window.__wbDebug!.setSkins([{ id: 'bumps', parts: ['wizard'] }, { id: 'bumps', parts: ['napoleon:rot'] }]);
            window.__wbDebug!.setFaces(['cheer', 'jump']);
          });
          await tick(page, 1);
        },
      },
      {
        ...base, name: `wobble-belts-a${sfx}`,
        run: async (page) => {
          await startMatch(page, '2p');
          await tick(page, 100);
          await page.evaluate(() => document.getElementById('ctrlhint')?.remove());
          await page.evaluate(() => {
            window.__wbDebug!.setSkins([{ id: 'bumps', parts: ['piratebelt'] }, { id: 'bumps', parts: ['leatherbelt:schwarz'] }]);
            window.__wbDebug!.setFaces(['cheer', 'jump']);
          });
          await tick(page, 1);
        },
      },
      {
        ...base, name: `wobble-belts-b${sfx}`,
        run: async (page) => {
          await startMatch(page, '2p');
          await tick(page, 100);
          await page.evaluate(() => document.getElementById('ctrlhint')?.remove());
          await page.evaluate(() => {
            window.__wbDebug!.setSkins([{ id: 'bumps', parts: ['piratebelt:blau'] }, { id: 'bumps', parts: ['leatherbelt:braun'] }]);
            window.__wbDebug!.setFaces(['cheer', 'jump']);
          });
          await tick(page, 1);
        },
      },
      {
        ...base, name: `wobble-belts-c${sfx}`,
        run: async (page) => {
          await startMatch(page, '2p');
          await tick(page, 100);
          await page.evaluate(() => document.getElementById('ctrlhint')?.remove());
          await page.evaluate(() => {
            window.__wbDebug!.setSkins([{ id: 'bumps', parts: ['leatherbelt'] }, { id: 'bumps', parts: ['piratebelt:lila'] }]);
            window.__wbDebug!.setFaces(['cheer', 'jump']);
          });
          await tick(page, 1);
        },
      },
      // #126/#127: all hair styles (without and with cap) and all moustaches, two blobs per scenario; desktop only, the geometry does not depend on the viewport.
      ...(viewport === 'desktop' ? HAIR_SCENARIOS.map(({ name, skins }): Scenario => ({
        ...base, name,
        run: async (page) => {
          await startMatch(page, '2p');
          await tick(page, 100);
          await page.evaluate(() => document.getElementById('ctrlhint')?.remove());
          await page.evaluate((s) => {
            window.__wbDebug!.setSkins(s);
            window.__wbDebug!.setFaces(['cheer', 'smash']);
          }, skins);
          await tick(page, 1);
        },
      })) : []),
    ];
  }),
  ...(['desktop', 'mobile'] as const).map((viewport): Scenario => ({
    name: `wardrobe-new-${viewport}`, preset: 'wardrobeGold', viewport, compare: 'ref',
    run: async page => {
      await click(page, '#m-gold');
      await settleMenuScene(page);
      await click(page, '.inv-main[data-part="hardhat"]');
      await tick(page, 2);
    },
  })),
  ...(['desktop', 'mobile'] as const).map((viewport): Scenario => ({
    name: viewport === 'mobile' ? 'inventory-mobile' : 'inventory', preset: 'wardrobeInventory', viewport, compare: 'ref',
    run: async (page) => {
      await click(page, '#m-inv1');
      await headTab(page);
      await settleMenuScene(page);   // wait for the camera tween (350 ms = 21 ticks)
    },
  })),
  ...(['desktop', 'mobile'] as const).map((viewport): Scenario => ({
    name: viewport === 'mobile' ? 'inventory-hats-mobile' : 'inventory-hats', preset: 'wardrobeHats', viewport, compare: 'ref',
    run: async (page) => {
      await click(page, '#m-inv1');
      await headTab(page);
      await settleMenuScene(page);
    },
  })),
  ...(['desktop', 'mobile'] as const).map((viewport): Scenario => ({
    name: `inventory-body-${viewport}`, preset: 'wardrobeInventory', viewport, compare: 'ref',
    run: async (page) => {
      await click(page, '#m-inv1');
      await settleMenuScene(page);
      await pickTab(page, 'body');
      await settleMenuScene(page);
      await click(page, '.inv-main[data-part="herocape"]');
      await tick(page, 2);
    },
  })),
  // #2404: a profile that has bought nothing still sees the earn-gold hint below a price it cannot pay.
  { name: 'inventory-earning-hint', preset: 'wardrobeUnbought', viewport: 'desktop', compare: 'ref', run: async page => {
    await click(page, '#m-inv1');
    await settleMenuScene(page);
    await pickTab(page, 'body');
    await settleMenuScene(page);
    await click(page, '.inv-main[data-part="herocape"]');
    await tick(page, 2);
  } },
  ...(['desktop', 'mobile'] as const).map((viewport): Scenario => ({
    name: `inventory-ball-preview-${viewport}`, preset: 'wardrobeGold', viewport, compare: 'ref',
    run: async page => {
      await click(page, '#m-inv1'); await headTab(page); await settleMenuScene(page);
      await pickTab(page, 'ball');
      await click(page, '.inv-main[data-part="ball:donut"]'); await tick(page, 2);
    },
  })),
  ...(['desktop', 'mobile'] as const).map((viewport): Scenario => ({
    name: `inventory-colors-${viewport}`, preset: 'wardrobeGold', viewport, compare: 'ref',
    run: async page => {
      await click(page, '#m-inv1'); await settleMenuScene(page);
      await pickTab(page, 'color');
      await click(page, '.inv-main[data-part="Pink"]'); await tick(page, 2);   // a locked swatch: caption with price, Buy/No dock
    },
  })),
  { name: 'inventory-compact-landscape', preset: 'wardrobeHats', viewport: 'desktop', compare: 'ref', run: async page => {
    await page.setViewportSize({ width: 844, height: 390 });
    await page.evaluate(() => { dispatchEvent(new Event('resize')); window.__tick(2); });
    await click(page, '#m-inv1'); await headTab(page); await settleMenuScene(page);
    await pickTab(page, 'ball');
    await click(page, '.inv-main[data-part="ball:donut"]'); await tick(page, 2);
  } },
  ...(['head-top', 'color', 'hair'] as const).map((category): Scenario => ({
    name: `inventory-tablet-${category}`, preset: 'wardrobeHats', viewport: 'desktop', compare: 'ref',
    run: async page => {
      await page.setViewportSize({ width: 768, height: 1024 });
      await page.evaluate(() => { dispatchEvent(new Event('resize')); window.__tick(2); });
      await click(page, '#m-inv1');
      await click(page, `[data-chip="${category}"]`);
      await settleMenuScene(page);
    },
  })),
  { name: 'main-menu-small-portrait', preset: 'playerDonut', viewport: 'desktop', compare: 'ref', run: async page => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.evaluate(() => { dispatchEvent(new Event('resize')); window.__tick(2); });
    await settleMenuScene(page);
  } },
  { name: 'main-menu-duo-browser-landscape', preset: 'playerDonut', viewport: 'desktop', compare: 'ref', chromiumOnly: true, run: async page => {
    // Physical browser reading relayed in round 28: 871x553 visible CSS px, 34px bottom safe area.
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 0, right: 0, bottom: 34, left: 0 } });
    await page.setViewportSize({ width: 871, height: 553 });
    await page.evaluate(() => { dispatchEvent(new Event('resize')); window.__tick(2); });
    await settleMenuScene(page);
  } },
  { name: 'main-menu-compact-landscape', preset: 'playerDonut', viewport: 'desktop', compare: 'ref', run: async page => {
    await page.setViewportSize({ width: 844, height: 390 });
    await page.evaluate(() => { dispatchEvent(new Event('resize')); window.__tick(2); });
    await settleMenuScene(page);
  } },
  ...(['desktop', 'mobile'] as const).flatMap(viewport => [
    { name: `wardrobe-season-winter-${viewport}`, preset: 'wardrobeGold', viewport, compare: 'ref' as const, run: async (page: Page) => {
      await openShowcase(page);
      await pickTab(page, 'seasonal:winter');
      await tick(page, 2);
    } },
    { name: `wardrobe-showcase-sets-${viewport}`, preset: 'wardrobeGold', viewport, compare: 'ref' as const, run: async (page: Page) => {
      await openShowcase(page);
      await pickTab(page, 'sets');
      await tick(page, 2);
    } },
    { name: `wardrobe-snowman-${viewport}`, preset: 'wardrobeSnowman', viewport, compare: 'ref' as const, run: async (page: Page) => {
      await click(page, '#m-inv1');
      await pickTab(page, 'sets');
      await settleMenuScene(page);
    } },
    { name: `inventory-sets-${viewport}`, preset: 'wardrobeSets', viewport, compare: 'ref' as const, run: async (page: Page) => {
      await click(page, '#m-inv1');
      await pickTab(page, 'sets');
      await settleMenuScene(page);
    } },
  ]),
  { name: 'main-menu-mobile', preset: 'player', viewport: 'mobile', compare: 'ref', run: settleMenuScene },
  { ...setup('setup-bot-mobile', 'bot', 'mobile'), compare: 'ref' },
];

/**
 * Crop scenarios (#1229): surfaces whose icons are a small share of the full frame, compared as an element crop.
 * Each reuses the base scenario's preset, viewport and run, so the crop shows the state the full frame already proves.
 * Mutation proof per surface: one wrong icon in the crop changes a large share of the crop (see the PR).
 */
const cropOf = (base: string, name: string, crop: string): Scenario => {
  const b = SCENARIOS.find(s => s.name === base);
  if (!b || b.sameAs || b.crop) throw new Error(`cropOf: '${base}' is not a full-frame scenario that owns its ref`);
  return { ...b, name, crop };
};
/** A permanent colour bought in its wardrobe category; independent of the newest release. */
const wardrobeBuyToast = async (page: Page) => {
  await click(page, '#m-inv1'); await settleMenuScene(page);
  await pickTab(page, 'color');
  await tick(page, 2);
  await click(page, '.inv-main[data-part="Pfirsich"]');
  await tick(page, 2);
  await click(page, '#inv-buy');
  await tick(page, 2);
  await expect(page.locator('#toast .toast-item .ic')).toBeVisible();
};
/** A won full bot match: its award card carries the streak line with the flame icon (2p games have none). */
const botWinAwards = async (page: Page) => {
  await startMatch(page, 'bot');
  await tick(page, 100);
  // A bot match is a set series: win sets until the overlay opens (the bot never scores; the player idles).
  for (let n = 0; n < 8 && await page.locator('#gameover').evaluate(e => (e as HTMLElement).hidden); n++) {
    await page.evaluate(() => { window.__wbDebug!.setScore([14, 0]); const over = document.getElementById('gameover')!; for (let i = 0; i < 40 && over.hidden; i++) window.__tick(100); });
  }
  await expectShown(page, '#gameover');
  await tick(page, 400);   // the xp and gold counters finish counting up
  await finishAnimations(page);
  await expect(page.locator('#gameover .awline.streak')).toBeVisible();
};
SCENARIOS.push(
  ...(['leprechaun', 'easterbunny', 'gingerbread', 'frog', 'giraffe'] as const).map((id): Scenario => ({
    ...cropOf('wardrobe-showcase-sets-desktop', `set-card-${id}`, `#inv-grid .inv-set[data-set="${id}"] canvas`),
    preset: 'playerPatternSets',
  })),
  { name: 'crop-award-streak', preset: 'player', viewport: 'desktop', compare: 'ref', query: '?wbdebug=1', crop: '#gameover .awline.streak', chromiumOnly: true, run: botWinAwards },
  { name: 'crop-award-streak-mobile', preset: 'player', viewport: 'mobile', compare: 'ref', query: '?wbdebug=1', crop: '#gameover .awline.streak', chromiumOnly: true, run: botWinAwards },
  cropOf('wardrobe-new-desktop', 'crop-wardrobe-showcase-tabs', '#inv-cats'),
  cropOf('wardrobe-new-mobile', 'crop-wardrobe-showcase-tabs-mobile', '#inv-cats'),
  cropOf('inventory', 'crop-wardrobe-categories', '#inv-cats'),
  cropOf('inventory-mobile', 'crop-wardrobe-categories-mobile', '#inv-cats'),
  cropOf('inventory-hats', 'crop-wardrobe-lock', '.inv-lock'),
  cropOf('inventory-hats-mobile', 'crop-wardrobe-lock-mobile', '.inv-lock'),
  cropOf('gold-wardrobe-desktop', 'crop-wardrobe-dice', '.inv-tile:has(.inv-dice)'),
  cropOf('gold-wardrobe-mobile', 'crop-wardrobe-dice-mobile', '.inv-tile:has(.inv-dice)'),
  cropOf('main-menu-history', 'crop-home-quick-bar', '.home-quick'),
  cropOf('main-menu-history-mobile', 'crop-home-quick-bar-mobile', '.home-quick'),
  cropOf('main-menu', 'crop-home-rail', '.home-rail'),
  cropOf('main-menu-mobile', 'crop-home-rail-mobile', '.home-rail'),
  { name: 'crop-toast-icon', preset: 'wardrobeGold', viewport: 'desktop', compare: 'ref', crop: '#toast .toast-item .ic', run: wardrobeBuyToast },
  { name: 'crop-toast-icon-mobile', preset: 'wardrobeGold', viewport: 'mobile', compare: 'ref', crop: '#toast .toast-item .ic', run: wardrobeBuyToast },
);
