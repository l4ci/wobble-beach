import { clickTile, showTile } from '../support/play-panel';
import { pickSetupInput } from '../visual/menu-entry';
import { leaveFirstMatch } from '../support/first-match';
import { QUICK_ALTERNATIVES_MS } from '../../src/config/net';
import { CUSTOM_DEFAULT } from '../../src/config/rules';
import { XP_PER_GAME, XP_PER_POINT } from '../../src/data/economy';
import { IDLE } from '../../src/sim/input-frame';
import { newMatchState, restartMatch, stepMatch } from '../../src/sim/match';
import { seededRng } from '../../src/sim/rng';
import { expect, type Browser, type Page } from '@playwright/test';
import { checksumMatch } from '../../src/sim/checksum';
import { encodeQr } from '../../src/ui/components/qr-encode';
import { configFromRules, replayMatch, type InputLog } from '../../src/sim/replay';
import { deData } from '../../src/i18n/lang/de/data';
import { dismissFullscreenOffer } from '../support/fullscreen-offer';
import { submitOnboarding } from '../support/onboarding';
import { signalingUrl, test } from './signaling';
import { appUrl, closeOpenedPages, openApp, openPage, type Build, type Side } from './online-player';
import {
  advancePeers as advanceBoth, drivePeersUntil as driveUntil, drivePeersWithin as driveWithin, freezePeers as freezeBoth,
  installPeerClock as installPauseClock, settlePeerDelivery,
} from './controlled-peers';

// The built app, twice, over a real WebRTC link and a fresh test-scoped signaling server.
const shown = (page: Page, sel: string) => expect(page.locator(sel)).toHaveJSProperty('hidden', false);

/** The point callouts a winner and a loser can read online (#2887), a touch fault included. */
const CHEERS: string[] = [...deData['quip.player'], ...deData['quip.gift2p']], LOSSES: string[] = [...deData['quip.bot'], ...deData['quip.botGreedy']];

const stirring: ReturnType<typeof setInterval>[] = [];
test.afterEach(async () => {
  stirring.splice(0).forEach(clearInterval);
  await closeOpenedPages();
});

/**
 * 282: a real-time match left to itself would hit the 30 s AFK expiry. A short key press every few seconds is
 * genuine activity (it resets the clock) yet barely moves the blob, so the points still fall by themselves.
 */
function keepActive(pages: Page[]): void {
  stirring.push(setInterval(() => {
    for (const p of pages) void p.keyboard.down('d').then(() => p.waitForTimeout(250) /* real wait: the key is held for a quarter of a second */).then(() => p.keyboard.up('d')).catch(() => {});
  }, 4_000));
}

/** Version-1 persisted equipment fixture (the app upgrades it on load), then a real app reload. */
async function equipBallFixture(page: Page, ball: 'ball:earth' | 'ball:swirl') {
  await page.evaluate(ball => {
    const profiles = JSON.parse(localStorage.getItem('bv.identities')!);
    profiles[0].ball = ball; profiles[0].ballEquipmentVersion = 1;
    profiles[0].inventory = [...new Set([...profiles[0].inventory, 'ball:logo', ball])];
    localStorage.setItem('bv.identities', JSON.stringify(profiles));
  }, ball);
  await page.reload();
  // Page-side wait is safe: its callers open the app without a fake clock, so the page's animation frames run (#2193).
  await page.waitForFunction(() => !!window.__wbDebug);
}
const expectServingBall = async (page: Page) => {
  const w = await page.evaluate(() => window.__wbDebug!.online.world());
  expect(w.ballBySide).toEqual(['ball:earth', 'ball:swirl']);
  expect(w.renderedBall).toBe(w.server === 0 ? 'ball:earth' : 'ball:swirl');
};
/** The play screen (`m-sub`) with the Online card. */
const openPlay = async (page: Page) => {
  if (await page.locator('#m-sub').evaluate(e => !(e as HTMLElement).hidden)) return;
  await dismissFullscreenOffer(page);   // a reload before the first match brings the offer (#2160)
  await page.click('#m-playbig');
  // The first PLAY after onboarding starts a match at once (#2160): leave it and press PLAY again.
  if (await page.locator('#menu.hidden').count()) { await leaveFirstMatch(page); await page.click('#m-playbig'); }
  await shown(page, '#m-sub');
};
const openLobby = async (page: Page) => {
  if (await page.locator('#m-online').evaluate(e => !(e as HTMLElement).hidden)) return;
  await openPlay(page); await clickTile(page, '#oc-friend'); await shown(page, '#m-online');
};
/** Quick-Match as players start it: from the Online card of the play screen. */
const quickMatch = async (page: Page) => { await openPlay(page); await clickTile(page, '#oc-quick'); };
const profileOf = (page: Page) => page.evaluate(() => {
  const p = (JSON.parse(localStorage.getItem('bv.identities')!) as { name: string; color: string; skin: { id: string } }[])[0];
  return { name: p.name, color: p.color, skinId: p.skin.id };
});
const phase = (page: Page) => page.evaluate(() => window.__wbDebug!.online.phase);
/** The sim's own phase (`countdown`, `serve`, `play`, ...), not the online session phase above. */
const simPhase = (page: Page) => page.evaluate(() => window.__wbDebug!.online.world().phase);
/** The 3-2-1 and the serve are over: blobs and the ball move for real. */
/** The menu button keeps its match icon until the player leaves the result (#3098). */
const keepsMenuIcon = async (page: Page) => {
  await expect(page.locator('#menubtn .mb-burger')).toBeVisible();
  await expect(page.locator('#menubtn .mb-text')).toBeHidden();
};
const inPlay = (page: Page) => expect.poll(() => simPhase(page), { timeout: 15_000 }).toBe('play');
/** Ticks the paused side may still run while its frames drain (input delay and the other side's lead). */
const HOLD_SLACK = 30;
const ticks = (page: Page) => page.evaluate(() => window.__wbDebug!.online.ticks());

/** Both sides on the status screen with "Match gefunden"; the host is `a`. */
async function pair(a: Side, b: Side, pick: (page: Page) => Promise<void>): Promise<string> {
  await openLobby(a.page);
  await pick(a.page);
  await a.page.click('#ol-create');
  await expect(a.page.locator('#os-code')).toHaveText(/^[A-HJ-NP-Z2-9]{4}$/);
  const code = (await a.page.locator('#os-code').textContent())!;
  await openLobby(b.page);
  await b.page.click('#ol-tab-join'); await b.page.fill('#ol-code', code);
  await b.page.click('#ol-join');
  // WebRTC handshake between two fresh contexts; the default 5 s runs out under load.
  for (const p of [a.page, b.page]) await expect(p.locator('#os-title')).toHaveText('Match gefunden', { timeout: 20_000 });
  return code;
}
const turboBo3 = async (page: Page) => {
  await page.locator('#ol-speed button', { hasText: 'Turbo' }).click();
  await page.locator('#ol-sets button', { hasText: 'Best of 3' }).click();
};

// #1218: the gate deletes its scratch folder, so a rare load failure left no error text. Keep the trace of a failed run
// (the manually opened contexts are traced too).
test.use({ trace: 'retain-on-failure' });

test('first-start peer acknowledges the fullscreen decision before using the menu', async ({ browser }) => {
  const { page } = await openApp(browser, 'First Start', 0);
  await expect(page.locator('#fullscreen-offer')).toHaveAttribute('data-offer-state', /^(open|settled)$/);
  await expect(page.locator('#fullscreen-offer')).not.toBeVisible();
  await openPlay(page);
  await shown(page, '#m-sub');
});

for (const supported of [true, false]) test(`first-start room link defers fullscreen ${supported ? 'offer' : 'install hint'} until the plain main menu`, async ({ browser }) => {
  const host = await openApp(browser, 'Invite Host', 0);
  await openLobby(host.page); await host.page.click('#ol-create');
  await expect(host.page.locator('#os-code')).toHaveText(/^[A-HJ-NP-Z2-9]{4}$/);
  const code = (await host.page.locator('#os-code').textContent())!;
  const { page } = await openPage(browser);
  await page.addInitScript(supported => {
    Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, value: supported });
    Reflect.set(window, '__fullscreenOpenCount', 0);
    // Count additions even if routing closes the dialog again in the same browser turn.
    new MutationObserver(records => {
      for (const record of records) if ((record.target as Element).id === 'fullscreen-offer' && record.attributeName === 'open' && record.oldValue === null) {
        Reflect.set(window, '__fullscreenOpenCount', Number(Reflect.get(window, '__fullscreenOpenCount')) + 1);
      }
    }).observe(document, { subtree: true, attributes: true, attributeFilter: ['open'], attributeOldValue: true });
  }, supported);
  const openedOffers = () => page.evaluate(() => Reflect.get(window, '__fullscreenOpenCount') as number);
  const offered = () => page.evaluate(() => Boolean(JSON.parse(localStorage.getItem('bv.settings') ?? '{}').fullscreenOffered));
  await page.goto(`${appUrl()}&room=${code}`);
  await shown(page, '#m-onboard');
  expect(await openedOffers()).toBe(0);
  await submitOnboarding(page, 'Invite Guest');
  await expect(page.locator('#os-title')).toHaveText('Match gefunden');
  expect(await openedOffers(), 'no transient dialog before or during the join').toBe(0);
  expect(await offered(), 'holding the offer must not mark it shown').toBe(false);
  await expect(page.locator('#fullscreen-offer')).not.toBeVisible();
  // Direct-entry Back returns to the main-menu entry created by onboarding, without a reload.
  await page.click('#os-back');
  await shown(page, '#m-step1');
  expect(new URL(page.url()).searchParams.has('room')).toBe(false);
  await expect(page.locator('#fullscreen-offer')).toBeVisible();
  expect(await openedOffers()).toBe(1);
  await expect(page.locator('#fullscreen-accept')).toHaveJSProperty('hidden', !supported);
  await page.click('#fullscreen-decline');
  await expect.poll(offered).toBe(true);
  await openPlay(page); await page.click('#m-sub-back');
  expect(await openedOffers()).toBe(1);
});

test.describe('online duel in the app', () => {
  test.setTimeout(120_000);

  const storedResult = (page: Page) => page.evaluate(() => {
    const id = (JSON.parse(localStorage.getItem('bv.identities')!) as { id: string }[])[0]!.id;
    const stats = JSON.parse(localStorage.getItem(`bv.stats.${id}`) ?? '{}') as Record<string, number>;
    return { games: stats.games ?? 0, wins: stats.wins ?? 0, losses: stats.losses ?? 0, xp: stats.xp ?? 0, gold: stats.gold ?? 0 };
  });
  /** Quest gold (#1038) is paid on top of match gold and its board differs per profile: mark the stored quest state as unreadable so the quest service stays off. */
  const pinQuestBoard = async (page: Page) => {
    await page.evaluate(() => {
      const id = (JSON.parse(localStorage.getItem('bv.identities')!) as { id: string }[])[0]!.id;
      const stats = JSON.parse(localStorage.getItem(`bv.stats.${id}`) ?? '{}') as Record<string, unknown>;
      localStorage.setItem(`bv.stats.${id}`, JSON.stringify({ ...stats, quests: 'pinned-off' }));
    });
    await page.reload();
    // Wait for the booted menu, not only the hook: the hook mounts before boot ends, and while #m-step1 is still hidden
    // dismissFullscreenOffer reports 'inactive', so a later offer blocks the next click (#2193).
    await shown(page, '#m-step1');
  };
  // In a match the cog is hidden: pause (Escape) if the pause list is not up, then open Settings from it.
  async function openSettingsFromPause(page: Page): Promise<void> {
    if (!(await page.locator('#m-pause').isVisible())) await page.keyboard.press('Escape');
    await page.click('#p-settings');
  }
  async function pauseMatch(browser: Browser, kind: 'code' | 'quick', build: Build = 'dist', prepare?: (pages: Page[]) => Promise<void>): Promise<[Side, Side]> {
    // Install before navigation: timers, rAF and performance share one origin from boot.
    const a = await openApp(browser, 'Anna', 0, {}, build, installPauseClock);
    const b = await openApp(browser, 'Ben', 3, {}, build, installPauseClock);
    const pages = [a.page, b.page];
    await prepare?.(pages);
    if (kind === 'code') {
      await pair(a, b, async () => {});
      await freezeBoth(pages);
      await a.page.click('#os-start');
    } else {
      await quickMatch(a.page);
      await openPlay(b.page);
      // Freeze before the second Quick action can pair and auto-start either peer.
      await freezeBoth(pages);
      await clickTile(b.page, '#oc-quick');
    }
    // The handshake runs in real time while only the app clock is driven: the wait ends on the state, the test timeout bounds it.
    await driveUntil(pages, async () => (await Promise.all(pages.map(phase))).every(p => p === 'playing'), 0);
    await settlePeerDelivery(pages);
    return [a, b];
  }
  async function pauseGuest(a: Side, b: Side): Promise<void> {
    await b.page.keyboard.press('Escape');
    await expect.poll(() => phase(a.page)).toBe('paused-remote');
    await expect.poll(() => phase(b.page)).toBe('paused-local');
    await settlePeerDelivery([a.page, b.page]);
    await advanceBoth([a.page, b.page], 32, 16); // paint the acknowledged pause while time stays controlled
    await expect(a.page.locator('#op-note')).toContainText('Gegner pausiert (Menü)');
    await expect(b.page.locator('#op-note')).toContainText('Du pausierst');
    for (const p of [a.page, b.page]) {
      await expect(p.locator('#op-note')).toContainText(/Automatisches Ende in \d+ s/);
      await expect(p.locator('#op-note')).toContainText(/Dein Pausenkonto: \d+ s/);
    }
    // The paused player's menu must not cover the live countdown.
    expect(await b.page.locator('#op-note').evaluate(note => {
      const previous = note.style.pointerEvents;
      note.style.pointerEvents = 'auto';
      try {
        const box = note.getBoundingClientRect();
        return note.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
      } finally { note.style.pointerEvents = previous; }
    })).toBe(true);
  }

  for (const kind of ['code', 'quick'] as const) {
    test(`222 ${kind}: 15-second scoreless pause counts neither profile and rematch resets budgets`, async ({ browser }) => {
      const [a, b] = await pauseMatch(browser, kind);
      const before = await Promise.all([a.page, b.page].map(storedResult));
      await pauseGuest(a, b);
      for (const p of [a.page, b.page]) await expect(p.locator('#op-note')).toContainText(/Automatisches Ende in 1[45] s/);
      // Slow runner actions must not spend either peer's virtual pause budget.
      const snapshot = () => Promise.all([a.page, b.page].map(p => p.evaluate(() => ({
        now: performance.now(), note: document.getElementById('op-note')!.textContent,
      }))));
      const frozen = await snapshot();
      await a.page.waitForTimeout(500);   // real wait: the test states that real time passing leaves a paused budget alone
      expect(await snapshot()).toEqual(frozen);
      await advanceBoth([a.page, b.page], 15_100);
      for (const p of [a.page, b.page]) {
        await expect.poll(() => phase(p)).toBe('ended');
        await advanceBoth([a.page, b.page], 32, 16);
        await expect(p.locator('#oe-note')).toContainText('Vor dem ersten Punkt');
        await expect(p.locator('#menu')).toHaveClass(/hidden/);
        await expect(p.locator('#oe-rematch')).toBeVisible();
      }
      expect(await Promise.all([a.page, b.page].map(storedResult))).toEqual(before);
      await a.page.click('#oe-rematch'); await b.page.click('#oe-rematch');
      for (const p of [a.page, b.page]) await expect.poll(() => phase(p)).toBe('playing');
      await pauseGuest(a, b);
      for (const p of [a.page, b.page]) await expect(p.locator('#op-note')).toContainText('Dein Pausenkonto: 30 s');
      expect([...a.errors, ...b.errors]).toEqual([]);
    });

    test(`222 ${kind}: after a point the active peer ends 30-second pause without rewards`, async ({ browser }) => {
      const [a, b] = await pauseMatch(browser, kind);
      for (const p of [a.page, b.page]) await p.evaluate(() => window.__wbDebug!.setScore([1, 0]));
      const before = await Promise.all([a.page, b.page].map(storedResult));
      await pauseGuest(a, b);
      await expect(a.page.locator('#op-end')).toBeHidden();
      await advanceBoth([a.page, b.page], 30_100);
      await expect(a.page.locator('#op-end')).toBeVisible();
      await expect(b.page.locator('#op-end')).toBeHidden();
      await a.page.getByRole('button', { name: 'Match beenden und gewinnen' }).click();
      for (const p of [a.page, b.page]) {
        await expect.poll(() => phase(p)).toBe('ended');
        await advanceBoth([a.page, b.page], 32, 16);
        await expect(p.locator('#oe-note')).toHaveText('Die Pause war zu lang. Anna gewinnt das Match.');
        await expect(p.locator('#menu')).toHaveClass(/hidden/);
      }
      const after = await Promise.all([a.page, b.page].map(storedResult));
      expect(after).toEqual(before.map((stats, i) => ({ ...stats, games: stats.games + 1, wins: stats.wins + Number(i === 0), losses: stats.losses + Number(i === 1) })));
      await a.page.click('#oe-rematch'); await b.page.click('#oe-rematch');
      for (const p of [a.page, b.page]) await expect.poll(() => phase(p)).toBe('playing');
      await pauseGuest(a, b);
      for (const p of [a.page, b.page]) await expect(p.locator('#op-note')).toContainText('Dein Pausenkonto: 30 s');
      expect([...a.errors, ...b.errors]).toEqual([]);
    });
  }

  /** 282: the idle side warns after 15 s of controlled time, play keeps running, and 30 s ends the match the same way on both peers. */
  async function afkMatch(browser: Browser, score: [number, number]): Promise<[Side, Side]> {
    const [a, b] = await pauseMatch(browser, 'code');
    for (const p of [a.page, b.page]) await p.evaluate(s => window.__wbDebug!.setScore(s), score);
    return [a, b];
  }
  const afkVisible = async (pages: Page[], text: RegExp) => {
    for (const p of pages) {
      await expect(p.locator('#op-afk')).toBeVisible();
      await expect(p.locator('#op-afk-text')).toHaveText(text);
      await expect(p.locator('#op-afk-count')).toHaveText(/^\d+ s( · \d+ s)?$/);
    }
  };

  test('282 AFK: matching warning, play continues, input clears it and expiry scores the same on both peers', async ({ browser }) => {
    test.setTimeout(240_000);
    const [a, b] = await afkMatch(browser, [1, 0]);
    const pages = [a.page, b.page];
    const before = await Promise.all(pages.map(storedResult));
    await a.page.keyboard.down('d');
    const ticksBefore = await Promise.all(pages.map(ticks));
    await advanceBoth(pages, 15_600);
    await afkVisible([a.page], /^Ben ist inaktiv\.$/);
    await afkVisible([b.page], /^Du bist inaktiv\. Bewege dich, um weiterzuspielen\.$/);
    for (const p of pages) expect(await phase(p)).toBe('playing');   // the warning never freezes play
    const ticksWarn = await Promise.all(pages.map(ticks));
    ticksWarn.forEach((n, i) => expect(n).toBeGreaterThan(ticksBefore[i]!));
    const counts = await Promise.all(pages.map(p => p.locator('#op-afk-count').textContent()));
    expect(counts[0]).toBe(counts[1]);
    // Meaningful input clears the warning on both peers.
    // #463: each player has one active device (WASD by default), so peer B clears it with an A press.
    await b.page.keyboard.down('a');
    await advanceBoth(pages, 1_000);
    await b.page.keyboard.up('a');
    for (const p of pages) await expect(p.locator('#op-afk')).toBeHidden();
    // A fresh 30 s of silence ends it: Anna (1:0 up, still active) wins on both sides.
    await advanceBoth(pages, 15_600);
    await afkVisible(pages, /inaktiv/);
    await advanceBoth(pages, 15_000);
    for (const p of pages) {
      await driveWithin(pages, async () => (await phase(p)) === 'ended', 5_000);
      await advanceBoth(pages, 32, 16);
      await expect(p.locator('#oe-note')).toContainText(p === a.page ? 'Dein Gegner war zu lange inaktiv. Du gewinnst das Match.' : 'Du warst zu lange inaktiv. Anna gewinnt das Match.');
      await expect(p.locator('#op-afk')).toBeHidden();
    }
    const after = await Promise.all(pages.map(storedResult));
    expect(after[0]!.wins).toBe(before[0]!.wins + 1);
    expect(after[1]!.losses).toBe(before[1]!.losses + 1);
    expect(after[0]!.games).toBe(before[0]!.games + 1);
    expect(after[1]!.games).toBe(before[1]!.games + 1);
    await a.page.keyboard.up('d');
    expect([...a.errors, ...b.errors]).toEqual([]);
  });

  test('282 AFK: both idle at once resolve to one score-ranked winner with identical score on both peers', async ({ browser }) => {
    test.setTimeout(240_000);
    const [a, b] = await afkMatch(browser, [0, 0]);
    const pages = [a.page, b.page];
    const before = await Promise.all(pages.map(storedResult));
    await advanceBoth(pages, 15_600);
    await afkVisible(pages, /^Du bist inaktiv\. Bewege dich, um weiterzuspielen\. Anna ist inaktiv\.$|^Du bist inaktiv\. Bewege dich, um weiterzuspielen\. Ben ist inaktiv\.$/);
    await advanceBoth(pages, 15_000);
    const notes: string[] = [];
    for (const p of pages) {
      await driveWithin(pages, async () => (await phase(p)) === 'ended', 5_000);
      await advanceBoth(pages, 32, 16);
      await expect(p.locator('#oe-note')).toContainText(/gewinn(t|st) das Match|endet ohne Ergebnis/);
      notes.push((await p.locator('#oe-note').textContent())!);
    }
    // Same verdict from both sides: either one winner (one note says "Du gewinnst") or no result for both.
    const score = (n: string) => n.match(/Sätze .*$/)?.[0] ?? null;
    expect(score(notes[0]!)).toBe(score(notes[1]!));
    if (score(notes[0]!) === null) expect(notes.every(n => n.includes('ohne Ergebnis'))).toBe(true);
    else expect(notes.filter(n => n.includes('Du gewinnst'))).toHaveLength(1);
    const after = await Promise.all(pages.map(storedResult));
    if (score(notes[0]!) === null) expect(after).toEqual(before);
    else expect(after.map(r => r.wins - before[after.indexOf(r)]!.wins).sort()).toEqual([0, 1]);
    expect([...a.errors, ...b.errors]).toEqual([]);
  });

  test('272 Settings on both peers releases only the local pause and preserves confirmed state', async ({ browser }) => {
    const [a, b] = await runningMatch(browser, true);
    const before = await Promise.all([a.page, b.page].map(storedResult));
    await openSettingsFromPause(a.page);
    await shown(a.page, '#m-settings');
    await expect.poll(() => phase(b.page)).toBe('paused-remote');
    // Opening from an opponent's pause must acquire this peer's own pause intent.
    await openSettingsFromPause(b.page);
    await advanceBoth([a.page, b.page], 32, 16);
    for (const p of [a.page, b.page]) {
      await shown(p, '#m-settings');
      await expect.poll(() => phase(p)).toBe('paused-local');
      await expect.poll(() => p.evaluate(() => {
        const note = document.getElementById('online-pause')!.getBoundingClientRect();
        const card = document.getElementById('cardwrap')!.getBoundingClientRect();
        return note.bottom <= card.top;
      }), { message: 'The live pause budget must stay above the Settings card' }).toBe(true);
      await p.click('#m-settings-back');
      await shown(p, '#m-pause');
      await expect.poll(() => phase(p)).toBe('paused-local');
    }
    await a.page.click('#p-resume');
    await expect.poll(() => phase(a.page)).toBe('paused-remote');
    await expect.poll(() => phase(b.page)).toBe('paused-local');
    const held = await ticks(a.page);
    await advanceBoth([a.page, b.page], 500, 16);
    expect((await ticks(a.page)) - held).toBeLessThan(HOLD_SLACK);
    await b.page.click('#p-resume');
    for (const p of [a.page, b.page]) await expect.poll(() => phase(p)).toBe('playing');
    const checkpoint = Math.ceil((held + 90) / 300) * 300 - 1;
    await driveWithin([a.page, b.page], async () =>
      (await Promise.all([a.page, b.page].map(p => checksumAt(p, checkpoint)))).every(sum => sum !== null), 10_000);
    expect(await checksumAt(a.page, checkpoint)).toBe(await checksumAt(b.page, checkpoint));
    expect(await Promise.all([a.page, b.page].map(storedResult))).toEqual(before);
    expect([...a.errors, ...b.errors]).toEqual([]);
  });

  /** 346: the note sits clear of the pause title and every pause action, and stays readable. */
  const noteClearOfPauseMenu = (page: Page) => page.evaluate(() => {
    const note = document.getElementById('online-pause')!;
    const n = note.getBoundingClientRect();
    // The pause is a board (#1204): the whole panel and its X must stay clear of the note.
    const menu = [...document.querySelectorAll('#m-pause .board, #m-pause .pclose')]
      .map(el => el.getBoundingClientRect()).filter(r => r.width > 0);
    return {
      menu: menu.length,
      clear: menu.every(r => r.right <= n.left || r.left >= n.right || r.bottom <= n.top || r.top >= n.bottom),
      font: parseFloat(getComputedStyle(note).fontSize),
      inside: n.left >= 0 && n.right <= innerWidth && n.bottom <= innerHeight,
    };
  });
  for (const [label, w, h] of [['desktop', 1280, 720], ['phone portrait', 390, 844], ['phone landscape', 667, 375]] as const) {
    test(`346 pause note clears the pause menu, one or both paused (${label})`, async ({ browser }) => {
      const [a, b] = await pauseMatch(browser, 'code');
      for (const p of [a.page, b.page]) await p.setViewportSize({ width: w, height: h });
      // Native resize delivery can follow a fixed fake-clock advance. Wait for
      // the app's actual viewport before targeting its fixed-position controls.
      await driveUntil([a.page, b.page], async () => (await Promise.all([a.page, b.page].map(p =>
        p.evaluate(({ width, height }) => {
          const body = document.body.getBoundingClientRect();
          const canvas = document.querySelector<HTMLCanvasElement>('#c')!.getBoundingClientRect();
          return [body, canvas].every(r => Math.abs(r.width - width) < 1 && Math.abs(r.height - height) < 1);
        }, { width: w, height: h })))).every(Boolean));
      await openSettingsFromPause(a.page);
      await shown(a.page, '#m-settings');
      await a.page.click('#m-settings-back');
      await shown(a.page, '#m-pause');
      await expect.poll(() => phase(b.page)).toBe('paused-remote');
      await advanceBoth([a.page, b.page], 32, 16);
      await expect.poll(async () => (await noteClearOfPauseMenu(a.page)).menu, { message: 'the pausing side shows the menu' }).toBeGreaterThan(0);
      for (const p of [a.page, b.page]) {
        await expect.poll(async () => (await noteClearOfPauseMenu(p)).clear, { message: 'one paused' }).toBe(true);
      }
      await openSettingsFromPause(b.page);
      await shown(b.page, '#m-settings');
      await b.page.click('#m-settings-back');
      await shown(b.page, '#m-pause');
      await advanceBoth([a.page, b.page], 32, 16);
      for (const p of [a.page, b.page]) {
        await expect.poll(() => phase(p)).toBe('paused-local');
        await expect.poll(async () => (await noteClearOfPauseMenu(p)).clear, { message: 'both paused' }).toBe(true);
        const m = await noteClearOfPauseMenu(p);
        expect(m.menu).toBeGreaterThan(0);
        expect(m.font).toBeLessThan(26);
        expect(m.font).toBeGreaterThanOrEqual(13);
        expect(m.inside).toBe(true);
      }
      expect([...a.errors, ...b.errors]).toEqual([]);
    });
  }

  const endIsHitTarget = async (page: Page) => {
    await expect(page.locator('#oe-rematch')).toBeVisible();
    expect(await page.locator('#oe-rematch').evaluate(button => {
      const r = button.getBoundingClientRect();
      return button.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    })).toBe(true);
  };

  test('3326 the controls editor opens over an online match, Back returns to its settings and the match goes on', async ({ browser }) => {
    // Arrange controls stands on touch devices only.
    const phone = { hasTouch: true, viewport: { width: 390, height: 844 } };
    const a = await openApp(browser, 'Anna', 0, phone), b = await openApp(browser, 'Ben', 3);
    await pair(a, b, turboBo3);
    await a.page.click('#os-start');
    for (const p of [a.page, b.page]) await expect.poll(() => phase(p)).toBe('playing');
    await a.page.click('#menubtn');
    await a.page.click('#p-settings');
    await a.page.click('#settings-tab-input');
    const arrange = a.page.locator('#settings-arrange');
    await expect(arrange).toHaveAttribute('aria-disabled', 'false');
    await arrange.click();
    await expect(a.page.locator('#m-touch')).toBeVisible();
    await a.page.goBack();
    await expect(a.page.locator('#m-touch')).toBeHidden();
    await expect(arrange).toBeFocused();
    await arrange.click();
    await a.page.click('#te-done');
    await expect(arrange).toBeFocused();
    await expect.poll(() => phase(a.page)).toBe('paused-local');
    await a.page.click('#m-settings-back');
    await a.page.click('#p-resume');
    for (const p of [a.page, b.page]) await expect.poll(() => phase(p)).toBe('playing');
    expect([...a.errors, ...b.errors]).toEqual([]);
  });

  test('272 Settings reopen consumes the normal deadline and timeout dismisses the editor exactly once', async ({ browser }) => {
    const [a, b] = await pauseMatch(browser, 'code');
    const before = await Promise.all([a.page, b.page].map(storedResult));
    await openSettingsFromPause(b.page);
    await shown(b.page, '#m-settings');
    await expect.poll(() => phase(a.page)).toBe('paused-remote');
    await settlePeerDelivery([a.page, b.page]);
    await advanceBoth([a.page, b.page], 32, 16); // baseline the painted pause before measuring five seconds
    await advanceBoth([a.page, b.page], 5000);
    await expect(b.page.locator('#op-note')).toContainText(/Dein Pausenkonto: 2[45] s/);
    await b.page.click('#m-settings-back');
    await shown(b.page, '#m-pause');
    await b.page.click('#p-settings');
    await shown(b.page, '#m-settings');
    // A duplicate activation cannot capture Settings as its own return destination.
    await b.page.locator('#p-settings').evaluate(button => (button as HTMLButtonElement).click());
    await b.page.click('#m-settings-back');
    await shown(b.page, '#m-pause');
    await expect.poll(() => phase(b.page)).toBe('paused-local');
    await b.page.click('#p-settings');
    await shown(b.page, '#m-settings');
    await advanceBoth([a.page, b.page], 10_100);
    for (const p of [a.page, b.page]) {
      await expect.poll(() => phase(p)).toBe('ended');
      await advanceBoth([a.page, b.page], 32, 16);
      await expect(p.locator('#m-settings')).toBeHidden();
      await expect(p.locator('#menu')).toHaveClass(/hidden/);
      await endIsHitTarget(p);
    }
    expect(await Promise.all([a.page, b.page].map(storedResult))).toEqual(before);
    await a.page.click('#oe-rematch'); await b.page.click('#oe-rematch');
    for (const p of [a.page, b.page]) await expect.poll(() => phase(p)).toBe('playing');
    expect(await Promise.all([a.page, b.page].map(storedResult))).toEqual(before);
    expect([...a.errors, ...b.errors]).toEqual([]);
  });

  test('272 eligible remote end dismisses email-linked Account without extra awards', async ({ browser }) => {
    const [a, b] = await pauseMatch(browser, 'code', 'dist-cloud');
    const room = new URL(b.page.url()).searchParams.get('room');
    expect(room).not.toBeNull();
    for (const p of [a.page, b.page]) await p.evaluate(() => window.__wbDebug!.setScore([1, 0]));
    const before = await Promise.all([a.page, b.page].map(storedResult));
    await openSettingsFromPause(b.page);
    await shown(b.page, '#m-settings');
    await expect.poll(() => phase(a.page)).toBe('paused-remote');
    await b.page.evaluate(() => { location.hash = 'account-token=pending-link'; });
    await expect(b.page.locator('#m-account')).toBeVisible();
    await b.page.click('#ac-back');
    await expect(b.page).toHaveURL(/#\/settings$/);
    expect(new URL(b.page.url()).searchParams.get('room')).toBe(room);
    await shown(b.page, '#m-settings');
    await b.page.evaluate(() => { location.hash = 'account-token=another-link'; });
    await expect(b.page.locator('#m-account')).toBeVisible();
    await advanceBoth([a.page, b.page], 30_100);
    await expect(a.page.locator('#op-end')).toBeVisible();
    await a.page.click('#op-end');
    for (const p of [a.page, b.page]) {
      await expect.poll(() => phase(p)).toBe('ended');
      await advanceBoth([a.page, b.page], 32, 16);
      await expect(p.locator('#m-settings')).toBeHidden();
      await expect(p.locator('#m-account')).toBeHidden();
      await endIsHitTarget(p);
    }
    const after = before.map((stats, i) => ({ ...stats, games: stats.games + 1, wins: stats.wins + Number(i === 0), losses: stats.losses + Number(i === 1) }));
    expect(await Promise.all([a.page, b.page].map(storedResult))).toEqual(after);
    await a.page.click('#oe-rematch'); await b.page.click('#oe-rematch');
    for (const p of [a.page, b.page]) await expect.poll(() => phase(p)).toBe('playing');
    expect(await Promise.all([a.page, b.page].map(storedResult))).toEqual(after);
    expect([...a.errors, ...b.errors]).toEqual([]);
  });

  for (const kind of ['code', 'quick'] as const) {
    test(`272 ${kind} start while Settings is open retains the editor and establishes local pause`, async ({ browser }) => {
      const a = await openApp(browser, 'Anna', 0), b = await openApp(browser, 'Ben', 3);
      const before = await Promise.all([a.page, b.page].map(storedResult));
      let room: string;
      if (kind === 'code') {
        room = await pair(a, b, turboBo3);
        await b.page.click('#settings-button');
        await shown(b.page, '#m-settings');
        await a.page.click('#os-start');
      } else {
        await quickMatch(b.page);
        await expect(b.page.locator('#os-title')).toHaveText('Suche Gegner …');
        room = await b.page.evaluate(() => window.__wbDebug!.online.code);
        await b.page.click('#settings-button');
        await shown(b.page, '#m-settings');
        await quickMatch(a.page);
      }
      await expect.poll(() => phase(b.page), { timeout: 20_000 }).toBe('paused-local');
      await expect.poll(() => phase(a.page)).toBe('paused-remote');
      await shown(b.page, '#m-settings');
      if (kind === 'code') expect(await b.page.evaluate(() => window.__wbDebug!.online.code)).toBe(room);
      await b.page.click('#m-settings-back');
      await shown(b.page, '#m-pause');
      await expect.poll(() => phase(b.page)).toBe('paused-local');
      await b.page.click('#p-resume');
      for (const p of [a.page, b.page]) {
        await expect.poll(() => phase(p)).toBe('playing');
        await expect.poll(() => checksumAt(p, 299), { timeout: 20_000 }).not.toBeNull();
      }
      expect(await checksumAt(a.page, 299)).toBe(await checksumAt(b.page, 299));
      expect(await Promise.all([a.page, b.page].map(storedResult))).toEqual(before);
      expect([...a.errors, ...b.errors]).toEqual([]);
    });
  }

  test('272 Settings preserves the online lobby draft and the paired room', async ({ browser }) => {
    const a = await openApp(browser, 'Anna', 0), b = await openApp(browser, 'Ben', 3);
    const controls = await a.page.evaluate(() => {
      const legacy = [...document.querySelectorAll<HTMLElement>('#m-settings1,#m-settings2,#p-settings')];
      const shared = [...document.querySelectorAll<HTMLElement>('#settings-button')];
      const visible = [...legacy, ...shared].flatMap(button => {
        const r = button.getBoundingClientRect();
        return r.width && r.height ? [{ id: button.id, x: r.x, y: r.y, width: r.width, height: r.height }] : [];
      });
      return { legacy: legacy.length, shared: shared.length, visible };
    });
    console.log(`272 Settings controls on main: ${JSON.stringify(controls)}`);
    await openLobby(a.page);
    await a.page.click('#ol-tab-join'); await a.page.fill('#ol-code', 'AB');
    await expect(a.page.locator('#settings-button')).toBeVisible();
    await a.page.click('#ol-tab-create');   // the rules stand in the other tab (#3257); the code stays
    await turboBo3(a.page);
    await a.page.click('#settings-button');
    await shown(a.page, '#m-settings');
    await a.page.click('#m-settings-back');
    await shown(a.page, '#m-online');
    await expect(a.page.locator('#ol-code')).toHaveValue('AB');
    await expect(a.page.locator('#ol-speed [aria-pressed=true]')).toContainText('Turbo');
    await expect(a.page.locator('#ol-sets [aria-pressed=true]')).toHaveText('Best of 3');
    const room = await pair(a, b, async () => {});
    const players = await b.page.locator('#os-players').textContent();
    await b.page.click('#settings-button');
    await shown(b.page, '#m-settings');
    await b.page.click('#m-settings-back');
    await shown(b.page, '#m-online-status');
    await expect(b.page.locator('#os-title')).toHaveText('Match gefunden');
    expect(await b.page.evaluate(() => window.__wbDebug!.online.code)).toBe(room);
    expect(await b.page.locator('#os-players').textContent()).toBe(players);
    await a.page.click('#os-start');
    for (const p of [a.page, b.page]) await expect.poll(() => phase(p)).toBe('playing');
    expect([...a.errors, ...b.errors]).toEqual([]);
  });

  test('222 disconnected end offers a new room and preserves the unscored reason', async ({ browser }) => {
    // #2749: 601 driven 100 ms steps of rAF and timers took 31 to 54 s at load 10 to 16 and 1.2 to 1.6 min at load 50 to 55.
    test.setTimeout(240_000);
    const [a, b] = await pauseMatch(browser, 'code');
    const before = await storedResult(a.page);
    await b.page.context().setOffline(true);
    await b.page.evaluate(() => window.__wbDebug!.online.dropLink());
    await expect.poll(() => phase(a.page)).toBe('reconnecting');
    await advanceBoth([a.page, b.page], 60_100);
    await expect.poll(() => phase(a.page)).toBe('ended');
    await advanceBoth([a.page, b.page], 32, 16);
    await expect(a.page.locator('#oe-note')).toContainText('ohne Wertung');
    await expect(a.page.locator('#oe-rematch')).toBeHidden();
    await expect(a.page.locator('#oe-newroom')).toBeVisible();
    expect(await storedResult(a.page)).toEqual(before);
    await a.page.click('#oe-newroom');
    await expect(a.page.locator('#os-code')).toHaveText(/^[A-HJ-NP-Z2-9]{4}$/);
    expect(a.errors).toEqual([]);
  });

  test('710 a dropped link reconnects to the same peer: its page certificate keeps the pinned fingerprint', async ({ browser }) => {
    const [a, b] = await pauseMatch(browser, 'code');
    const pages = [a.page, b.page];
    await b.page.evaluate(() => window.__wbDebug!.online.dropLink());
    // On a local link a drop is no synchronous phase change and both sides can relink between two polls, so the passing
    // `reconnecting` phase is no safe wait. Each page counts the data channels it has seen: a second one is the rebuilt link.
    const wire = () => Promise.all(pages.map(p => p.evaluate(() => ({ links: window.__peerWire.links(), open: window.__peerWire.open() }))));
    await driveUntil(pages, async () => (await wire()).every(w => w.links >= 2 && w.open) && (await Promise.all(pages.map(phase))).every(p => p === 'playing'), 20_000);
    expect([...a.errors, ...b.errors]).toEqual([]);
  });

  test('create, join, see the rules read-only, play 600 ticks to the same checksum', async ({ browser }) => {
    const a = await openApp(browser, 'Anna', 0), b = await openApp(browser, 'Ben', 3);
    await pair(a, b, turboBo3);

    for (const p of [a.page, b.page]) expect(await p.evaluate(() => JSON.parse(localStorage.getItem('bv.settings')!).playCounts?.online ?? 0)).toBe(0);

    // Guest: the host's name, colour and rules, no chip to operate; both: the way the link runs.
    const host = await profileOf(a.page);
    await expect(b.page.locator('#os-players')).toContainText(host.name);
    await expect(b.page.locator('#os-players .osp').first()).toHaveCSS('color', /rgb/);
    await expect(b.page.locator('#os-rules .pill')).toHaveText(['Turbo', 'Best of 3', 'Zuschauer: Freunde']);
    await expect(b.page.locator('#m-online-status button.chip')).toHaveCount(0);
    await expect(b.page.locator('#os-start')).toBeHidden();
    for (const p of [a.page, b.page]) await expect(p.locator('#os-link')).toHaveText('Direkt im LAN');

    await a.page.click('#os-start');
    for (const p of [a.page, b.page]) {
      await expect.poll(() => phase(p)).toBe('playing');
      await expect.poll(() => p.evaluate(() => JSON.parse(localStorage.getItem('bv.settings')!).playCounts.online)).toBe(1);
      expect(await p.evaluate(() => JSON.parse(localStorage.getItem('bv.settings')!).lastPlayedMode)).toBe('online');
      await expect(p.locator('#menu')).toHaveClass(/hidden/);
    }
    for (const p of [a.page, b.page]) await expect.poll(() => p.evaluate(() => window.__wbDebug!.online.checksum()), { timeout: 30_000 }).not.toBeNull();
    const [sa, sb] = await Promise.all([a, b].map(s => s.page.evaluate(() => window.__wbDebug!.online.checksum())));
    expect(sa).toBe(sb);
    expect(await ticks(a.page)).toBeGreaterThanOrEqual(600);

    // Each side shows the other's profile.
    expect(await a.page.evaluate(() => window.__wbDebug!.online.opponent())).toEqual(await profileOf(b.page));
    expect(await b.page.evaluate(() => window.__wbDebug!.online.opponent())).toEqual(host);
    expect([...a.errors, ...b.errors]).toEqual([]);
  });

  test('769 a reaction sent by either peer shows above the sender on both screens', async ({ browser }) => {
    const a = await openApp(browser, 'Anna', 0), b = await openApp(browser, 'Ben', 3);
    await pair(a, b, turboBo3);
    await a.page.click('#os-start');
    for (const p of [a.page, b.page]) await expect.poll(() => phase(p)).toBe('playing');
    // A page clears its reaction bubbles in the first frame of a new match: a reaction that arrives before that frame is wiped.
    // `ticks` only advance in a frame after that clear, so wait for it on both pages before the first key.
    for (const p of [a.page, b.page]) await expect.poll(() => ticks(p)).toBeGreaterThan(0);
    const shownOn = (p: Page) => p.evaluate(() => window.__wbDebug!.reactions());
    // Hold Q, aim up with W, release Q first (the aim follows the held keys): slot 0 is the thumbs up. The host plays side 0.
    await a.page.keyboard.down('q'); await a.page.keyboard.down('w');
    await a.page.keyboard.up('q'); await a.page.keyboard.up('w');
    for (const p of [a.page, b.page]) await expect.poll(() => shownOn(p)).toEqual(['thumbs', null]);
    // The guest answers with W+D (up right, slot 1 = laugh) above its own side 1.
    await b.page.keyboard.down('q'); await b.page.keyboard.down('w'); await b.page.keyboard.down('d');
    await b.page.keyboard.up('q'); await b.page.keyboard.up('d'); await b.page.keyboard.up('w');
    for (const p of [a.page, b.page]) await expect.poll(() => shownOn(p)).toEqual(['thumbs', 'laugh']);
    expect([...a.errors, ...b.errors]).toEqual([]);
  });

  test('2887 after a point the winner reads a cheer and the loser a losing text, on the host and the guest', async ({ browser }) => {
    // The callout exists only on the canvas: note each one the page draws, once per point, with the score at that moment.
    const watchCallouts = async (page: Page) => { await page.addInitScript(texts => {
      const seen: { text: string; score: number[] }[] = [];
      Object.assign(window, { __callouts: seen });
      const draw = CanvasRenderingContext2D.prototype.fillText;
      CanvasRenderingContext2D.prototype.fillText = function(...args: Parameters<typeof draw>) {
        const score = texts.includes(args[0]) ? window.__wbDebug?.online.world().confirmedScore : undefined;
        if (score && String(seen.at(-1)?.score) !== String(score)) seen.push({ text: args[0], score });
        Reflect.apply(draw, this, args);
      };
    }, [...CHEERS, ...LOSSES]); };
    const callouts = (page: Page) => page.evaluate(() => (window as unknown as { __callouts: { text: string; score: number[] }[] }).__callouts);
    const a = await openApp(browser, 'Anna', 0, {}, 'dist', watchCallouts), b = await openApp(browser, 'Ben', 3, {}, 'dist', watchCallouts);
    await pair(a, b, turboBo3);
    for (const p of [a.page, b.page]) await p.evaluate(() => { (window as unknown as { __callouts: unknown[] }).__callouts.length = 0; });   // the first match after onboarding was against a bot
    await a.page.click('#os-start');
    keepActive([a.page, b.page]);
    // Real points, until each side has won one and lost one.
    await expect.poll(async () => { const last = (await callouts(a.page)).at(-1); return !!last && Math.min(...last.score) > 0; }, { timeout: 90_000 }).toBe(true);
    const points = (await callouts(a.page)).length;
    await expect.poll(async () => (await callouts(b.page)).length).toBeGreaterThanOrEqual(points);
    for (const [side, peer] of [a, b].entries()) {
      let before = [0, 0];
      for (const { text, score } of (await callouts(peer.page)).slice(0, points)) {
        if (score.some((n, i) => n < before[i]!)) before = [0, 0];   // a new set
        const winner = score[0]! > before[0]! ? 0 : 1;
        expect(winner === side ? CHEERS : LOSSES, `side ${side} at ${score.join(':')}, won by side ${winner}`).toContain(text);
        before = score;
      }
    }
    expect([...a.errors, ...b.errors]).toEqual([]);
  });

  test('a code nobody has, a full room, another build', async ({ browser }) => {
    const a = await openApp(browser, 'Anna', 0), b = await openApp(browser, 'Ben', 3), c = await openApp(browser, 'Cleo', 4);

    await openLobby(b.page);
    await b.page.click('#ol-tab-join'); await b.page.fill('#ol-code', 'ZZZZ');
    await b.page.click('#ol-join');
    await expect(b.page.locator('#os-title')).toHaveText('Raum nicht gefunden');
    await b.page.click('#os-back');
    await shown(b.page, '#m-online');

    // "Raum ist voll" only exists during negotiation (M01 AC-3 narrowed, #193): a guest that
    // never answers holds the slot, here a plain signaling client, no app. Once a real pair
    // connects, signaling closes and the server deletes the room, so a third page sees
    // "Raum nicht gefunden" instead.
    await openLobby(a.page);
    await a.page.click('#ol-create');
    await expect(a.page.locator('#os-code')).toHaveText(/^[A-HJ-NP-Z2-9]{4}$/);
    const code = (await a.page.locator('#os-code').textContent())!;
    await b.page.evaluate(([url, c]) => new Promise<void>(resolve => {
      const ws = new WebSocket(url!);
      ws.addEventListener('open', () => ws.send(JSON.stringify({ t: 'join', code: c })));
      ws.addEventListener('message', () => resolve(), { once: true });
      (window as unknown as { __idle: WebSocket }).__idle = ws;
    }), [signalingUrl(), code]);
    await openLobby(c.page);
    await c.page.click('#ol-tab-join'); await c.page.fill('#ol-code', code);
    await c.page.click('#ol-join');
    await expect(c.page.locator('#os-title')).toHaveText('Raum ist voll');

    // Same flow with the guest on another build: both see the version message and a reload button.
    const d = await openApp(browser, 'Dora', 1), e = await openApp(browser, 'Emil', 2);
    await e.page.evaluate(() => window.__wbDebug!.online.setBuild('other-build'));
    await openLobby(d.page);
    await d.page.click('#ol-create');
    await expect(d.page.locator('#os-code')).toHaveText(/^[A-HJ-NP-Z2-9]{4}$/);
    const code2 = (await d.page.locator('#os-code').textContent())!;
    await openLobby(e.page);
    await e.page.click('#ol-tab-join'); await e.page.fill('#ol-code', code2);
    await e.page.click('#ol-join');
    for (const p of [d.page, e.page]) {
      await expect(p.locator('#os-title')).toHaveText('Andere Version – Seite neu laden');
      await expect(p.locator('#os-reload')).toBeVisible();
    }
    expect([a, b, c, d, e].flatMap(s => s.errors)).toEqual([]);
  });

  test('B losing window focus pauses the match and A reads why', async ({ browser }) => {
    const a = await openApp(browser, 'Anna', 0), b = await openApp(browser, 'Ben', 3);
    await pair(a, b, turboBo3);
    await a.page.click('#os-start');
    for (const p of [a.page, b.page]) await expect.poll(() => phase(p)).toBe('playing');
    await inPlay(b.page);   // the pause applies to a live phase
    await b.page.evaluate(() => window.dispatchEvent(new Event('blur')));
    await expect(a.page.locator('#online-pause')).toContainText('Gegner pausiert (Fenster verlassen)');
    await expect.poll(() => phase(a.page)).toBe('paused-remote');
    expect([...a.errors, ...b.errors]).toEqual([]);
  });

  test('the guest steers its blob with the touch stick, on both sides', async ({ browser }) => {
    const a = await openApp(browser, 'Anna', 0);
    const b = await openApp(browser, 'Ben', 3, { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
    await pair(a, b, async () => {});
    await a.page.click('#os-start');
    for (const p of [a.page, b.page]) await expect.poll(() => phase(p)).toBe('playing');
    await inPlay(b.page);   // after the countdown and the serve

    const x = (p: Page) => p.evaluate(() => window.__wbDebug!.online.blobX(1));
    const before = [await x(a.page), await x(b.page)];
    const cdp = await b.page.context().newCDPSession(b.page);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', px?: number, py?: number) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: px === undefined ? [] : [{ x: px, y: py!, id: 1 }] });
    // A touch counts only on a control (#3247): it starts on the stick and may then leave it.
    const stick = (await b.page.locator('#stick').boundingBox())!, sx = stick.x + stick.width / 2, sy = stick.y + stick.height / 2;
    await touch('touchStart', sx, sy);
    for (let d = 0; d <= 120; d += 20) await touch('touchMove', sx + d, sy);
    // The stick is held: the blob runs on both sides until it has left its spot.
    for (const [i, p] of [a.page, b.page].entries()) await expect.poll(async () => Math.abs(await x(p) - before[i]), { timeout: 10_000 }).toBeGreaterThan(20);
    await touch('touchEnd');
    // The same blob, one tick or two apart.
    await expect.poll(async () => Math.abs(await x(a.page) - await x(b.page)), { timeout: 10_000 }).toBeLessThan(40);
    expect([...a.errors, ...b.errors]).toEqual([]);
  });

  test('275 Custom agreed rules restrict both peers through results, rematch and disconnected exit', async ({ browser }) => {
    test.setTimeout(300_000);
    const a = await openApp(browser, 'Custom Host', 0), b = await openApp(browser, 'Custom Guest', 3);
    await pair(a, b, async page => {
      await page.locator('#ol-rules button', { hasText: 'Eigener Modus' }).click();
      await expect(page.locator('#ol-custom')).toBeVisible();   // Custom is chosen; its rows are the panel the next lines drive
      await pickSetupInput(page.locator('#olcu-points'), /^bis 5$/);
      await page.locator('#ol-custom .row', { hasText: 'Vorsprung' }).locator('.strip-opt', { hasText: 'Egal' }).click();
      await page.locator('#ol-rules button').first().click();
      await page.locator('#ol-rules button').last().click();
      await expect(page.locator('#ol-custom .row').nth(2).locator('.dd-val')).toHaveText('bis 5');
    });
    await a.page.click('#os-start');
    keepActive([a.page, b.page]);
    for (let round = 1; round <= 2; round++) {
      // Play real rallies to the custom five-point target: no score injection or mocked recorder.
      for (const p of [a.page, b.page]) {
        await expect(p.locator('#online-end')).toBeVisible({ timeout: 120_000 });
        await expect(p.locator('.award').first()).toBeVisible();
        // The award shows when the game is settled; the stats reach localStorage a moment later (they are saved under a Web Lock).
        await expect.poll(async () => (await storedResult(p)).games).toBe(round);
        const paid = await storedResult(p);
        expect(paid.xp).toBeGreaterThan(0);
        const world = await p.evaluate(() => window.__wbDebug!.online.world());
        expect(Math.max(...world.score)).toBe(5);
        // Reopening the menu and returning to results must not record or pay again.
        await p.keyboard.press('Escape'); await p.keyboard.press('Escape');
        expect(await storedResult(p)).toEqual(paid);
      }
      const [host, guest] = await Promise.all([storedResult(a.page), storedResult(b.page)]);
      expect([host.wins + guest.wins, host.losses + guest.losses]).toEqual([round, round]);
      if (round === 1) {
        await a.page.click('#oe-rematch'); await b.page.click('#oe-rematch');
        // The session phase flips to 'playing' at once, the end overlay only on the next frame: wait for it to go, or round 2 reads round 1's.
        for (const p of [a.page, b.page]) {
          await expect.poll(() => phase(p)).toBe('playing');
          await expect(p.locator('#online-end')).toHaveJSProperty('hidden', true);
        }
      }
    }
    const finalPaid = await Promise.all([a.page, b.page].map(storedResult));
    await a.page.evaluate(() => window.__wbDebug!.online.dropLink());
    for (const [i, p] of [a.page, b.page].entries()) {
      await expect(p.locator('#oe-newroom')).toBeVisible();
      await p.click('#oe-leave');
      await p.reload(); // persisted balances remain unchanged after leaving/reloading
      expect(await storedResult(p)).toEqual(finalPaid[i]);
    }
    expect([...a.errors, ...b.errors]).toEqual([]);
  });

  test('after the match both ask for a rematch and a new countdown starts in the same room', async ({ browser }) => {
    const a = await openApp(browser, 'Anna', 0), b = await openApp(browser, 'Ben', 3);
    await pair(a, b, async page => {
      // Own mode, one set to 5 points without a lead: any point at 4:4 decides.
      await page.locator('#ol-rules button', { hasText: 'Eigener Modus' }).click();
      await pickSetupInput(page.locator('#olcu-points'), /^bis 5$/);
      await page.locator('#ol-custom .row', { hasText: 'Vorsprung' }).locator('.strip-opt', { hasText: 'Egal' }).click();
    });
    await a.page.click('#os-start');
    for (const p of [a.page, b.page]) await expect.poll(() => phase(p)).toBe('playing');
    for (const p of [a.page, b.page]) await p.evaluate(() => window.__wbDebug!.setScore([4, 4]));
    for (const p of [a.page, b.page]) {
      await expect(p.locator('#online-end')).toHaveJSProperty('hidden', false, { timeout: 60_000 });
      await expect(p.locator('#oe-rematch')).toHaveText('Rematch');
      await keepsMenuIcon(p);
    }

    await a.page.click('#oe-rematch');
    await expect(a.page.locator('#oe-rematch')).toBeDisabled();
    await expect(a.page.locator('#oe-rematch')).toHaveText('Warte auf Gegner …');
    await b.page.click('#oe-rematch');
    for (const p of [a.page, b.page]) {
      await expect(p.locator('#online-end')).toHaveJSProperty('hidden', true, { timeout: 20_000 });
      await expect.poll(() => phase(p)).toBe('playing');
      await expect.poll(() => p.evaluate(() => JSON.parse(localStorage.getItem('bv.settings')!).playCounts.online)).toBe(2);
    }
    for (const p of [a.page, b.page]) await expect.poll(() => p.evaluate(() => window.__wbDebug!.online.checksum()), { timeout: 30_000 }).not.toBeNull();
    const [sa, sb] = await Promise.all([a, b].map(s => s.page.evaluate(() => window.__wbDebug!.online.checksum())));
    expect(sa).toBe(sb);
    expect([...a.errors, ...b.errors]).toEqual([]);
  });

  test('after the match each side saves its input log, and the replay in Node hits the final checksum', async ({ browser }) => {
    test.setTimeout(200_000);   // nobody steers: five points take a while
    const a = await openApp(browser, 'Anna', 0), b = await openApp(browser, 'Ben', 3);
    // Own mode to 5 points, one set, no lead; nobody steers, so the points fall by themselves. The score is not forced:
    // a replay only knows the frames, and a score set from outside is no frame.
    await pair(a, b, async page => {
      await page.locator('#ol-rules button', { hasText: 'Eigener Modus' }).click();
      await pickSetupInput(page.locator('#olcu-points'), /^bis 5$/);
      await page.locator('#ol-custom .row', { hasText: 'Vorsprung' }).locator('.strip-opt', { hasText: 'Egal' }).click();
    });
    await a.page.click('#os-start');
    for (const p of [a.page, b.page]) await expect.poll(() => phase(p)).toBe('playing');
    keepActive([a.page, b.page]);
    const logs: Array<InputLog & { side: number; seed: number; end: { reason: string; checksum: number } }> = [];
    const names: string[] = [];
    for (const p of [a.page, b.page]) {
      await expect(p.locator('#online-end')).toHaveJSProperty('hidden', false, { timeout: 100_000 });
      await expect(p.locator('#oe-log')).toHaveCount(0);   // players get no button; the export stays behind the debug hook
      const [download] = await Promise.all([p.waitForEvent('download'), p.evaluate(() => window.__wbDebug!.online.exportLog())]);
      names.push(download.suggestedFilename());
      logs.push(JSON.parse(await (await import('node:fs/promises')).readFile((await download.path())!, 'utf8')));
    }
    expect(names[0]).toMatch(/^wobble-beach-log-\d+-host\.json$/);
    expect(names[1]).toBe(names[0]!.replace('-host', '-guest'));
    expect(logs[1]!.frames).toEqual(logs[0]!.frames);
    for (const log of logs) {
      expect(log.end.reason).toBe('over');
      expect(checksumMatch(replayMatch(log))).toBe(log.end.checksum);
    }
    expect([...a.errors, ...b.errors]).toEqual([]);
  });

  test('touch taps on Rematch start the new match (the overlay is no gameplay input)', async ({ browser }) => {
    const touch = { hasTouch: true, viewport: { width: 844, height: 390 } };
    const a = await openApp(browser, 'Anna', 0, touch), b = await openApp(browser, 'Ben', 3, touch);
    await pair(a, b, async page => {
      // Own mode, one set to 5 points without a lead: any point at 4:4 decides.
      await page.locator('#ol-rules button', { hasText: 'Eigener Modus' }).click();
      await pickSetupInput(page.locator('#olcu-points'), /^bis 5$/);
      await page.locator('#ol-custom .row', { hasText: 'Vorsprung' }).locator('.strip-opt', { hasText: 'Egal' }).click();
    });
    await a.page.locator('#os-start').tap();
    for (const p of [a.page, b.page]) await expect.poll(() => phase(p)).toBe('playing');
    for (const p of [a.page, b.page]) await p.evaluate(() => window.__wbDebug!.setScore([4, 4]));
    for (const p of [a.page, b.page]) {
      await expect(p.locator('#online-end')).toHaveJSProperty('hidden', false, { timeout: 60_000 });
      await expect(p.locator('#oe-rematch')).toHaveText('Rematch');
    }

    await a.page.locator('#oe-rematch').tap();
    await expect(a.page.locator('#oe-rematch')).toBeDisabled();
    await expect(a.page.locator('#oe-rematch')).toHaveText('Warte auf Gegner …');
    await b.page.locator('#oe-rematch').tap();
    for (const p of [a.page, b.page]) {
      await expect(p.locator('#online-end')).toHaveJSProperty('hidden', true, { timeout: 20_000 });
      await expect.poll(() => phase(p)).toBe('playing');
    }
    for (const p of [a.page, b.page]) await expect.poll(() => p.evaluate(() => window.__wbDebug!.online.checksum()), { timeout: 30_000 }).not.toBeNull();
    const [sa, sb] = await Promise.all([a, b].map(s => s.page.evaluate(() => window.__wbDebug!.online.checksum())));
    expect(sa).toBe(sb);
    expect([...a.errors, ...b.errors]).toEqual([]);
  });

  test('a touch tap on Verlassen leaves the online match', async ({ browser }) => {
    const touch = { hasTouch: true, viewport: { width: 844, height: 390 } };
    const a = await openApp(browser, 'Anna', 0, touch), b = await openApp(browser, 'Ben', 3, touch);
    await pair(a, b, async page => {
      await page.locator('#ol-rules button', { hasText: 'Eigener Modus' }).click();
      await pickSetupInput(page.locator('#olcu-points'), /^bis 5$/);
      await page.locator('#ol-custom .row', { hasText: 'Vorsprung' }).locator('.strip-opt', { hasText: 'Egal' }).click();
    });
    await a.page.click('#os-start');
    for (const p of [a.page, b.page]) await expect.poll(() => phase(p)).toBe('playing');
    for (const p of [a.page, b.page]) await p.evaluate(() => window.__wbDebug!.setScore([4, 4]));
    for (const p of [a.page, b.page]) await expect(p.locator('#online-end')).toHaveJSProperty('hidden', false, { timeout: 60_000 });
    // The button keeps wobbling, so Playwright's stability check would never pass; a finger does not wait for that.
    const box = (await b.page.locator('#oe-leave').boundingBox())!;
    await b.page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    await expect(b.page.locator('#online-end')).toHaveJSProperty('hidden', true);
    await shown(b.page, '#m-step1');
    expect([...a.errors, ...b.errors]).toEqual([]);
  });

  // #2412: Give up in the online pause ends the match as a loss for the giver on both screens and keeps the link.
  const giveUpFrom = async (page: Page) => {
    if (!(await page.locator('#m-pause').isVisible())) await page.keyboard.press('Escape');
    await expect(page.locator('#p-main')).toHaveText('Aufgeben');
    await page.click('#p-main');
  };
  /** The pages run on a driven clock: let the message arrive, then paint the end board. */
  const settleAndPaint = async (a: Side, b: Side) => { await settlePeerDelivery([a.page, b.page]); await advanceBoth([a.page, b.page], 32, 16); };
  const bothEnded = async (a: Side, b: Side) => {
    for (const p of [a.page, b.page]) {
      await expect.poll(() => phase(p)).toBe('ended');
      await expect(p.locator('#online-end')).toHaveJSProperty('hidden', false);
      await expect(p.locator('#menu')).toHaveClass(/hidden/);
    }
  };

  test('2412 a give-up after points ends both sides on the end screen: the giver loses with a partial reward, the other reads that it gave up', async ({ browser }) => {
    const [a, b] = await pauseMatch(browser, 'code');
    for (const p of [a.page, b.page]) await p.evaluate(() => window.__wbDebug!.setScore([3, 2]));
    const before = await Promise.all([a.page, b.page].map(storedResult));
    await giveUpFrom(b.page);
    await settleAndPaint(a, b);
    await bothEnded(a, b);
    for (const p of [a.page, b.page]) await keepsMenuIcon(p);
    await expect(b.page.locator('#oe-note')).toContainText('Du hast aufgegeben: Niederlage gewertet');
    await expect(a.page.locator('#oe-note')).toContainText('Gegner hat aufgegeben: Sieg gewertet');
    await expect(b.page.locator('#online-end-title')).toHaveText('Niederlage');
    await expect(a.page.locator('#online-end-title')).toHaveText('Sieg!');
    for (const p of [a.page, b.page]) await expect(p.locator('#oe-note')).not.toContainText('verlassen');
    // The seat that gave up is paid for the points it played; the other seat wins; both count one game.
    await expect.poll(async () => (await storedResult(b.page)).games).toBe(before[1]!.games + 1);
    await expect.poll(async () => (await storedResult(a.page)).games).toBe(before[0]!.games + 1);
    const [sa, sb] = await Promise.all([a.page, b.page].map(storedResult));
    expect([sa.wins, sa.losses]).toEqual([before[0]!.wins + 1, before[0]!.losses]);
    expect([sb.wins, sb.losses]).toEqual([before[1]!.wins, before[1]!.losses + 1]);
    expect(sb.xp).toBeGreaterThan(before[1]!.xp);
    expect(sb.xp - before[1]!.xp).toBeLessThan(sa.xp - before[0]!.xp);
    // The link is still open, so the leaver's Rematch works without a new room.
    for (const p of [a.page, b.page]) { await expect(p.locator('#oe-rematch')).toBeEnabled(); await expect(p.locator('#oe-newroom')).toBeHidden(); }
    expect([...a.errors, ...b.errors]).toEqual([]);
  });

  test('2412 a give-up before the first point pays nothing and counts for nobody, and the leaver reads that', async ({ browser }) => {
    const [a, b] = await runningMatch(browser);
    const before = await Promise.all([a.page, b.page].map(storedResult));
    await giveUpFrom(a.page);
    await bothEnded(a, b);
    await expect(a.page.locator('#oe-note')).toHaveText('Du hast aufgegeben: keine Belohnung');
    await expect(b.page.locator('#oe-note')).toHaveText('Gegner hat aufgegeben: zählt nicht');
    for (const p of [a.page, b.page]) await expect(p.locator('#online-end-title')).toHaveText('Ungewertet');
    await a.page.waitForTimeout(500);   // real wait: a settlement would have landed by now
    expect(await Promise.all([a.page, b.page].map(storedResult))).toEqual(before);
    expect([...a.errors, ...b.errors]).toEqual([]);
  });

  // An unranked give-up keeps the link: either side may ask first, and the new match starts when both asked.
  for (const first of ['giver', 'other'] as const) {
    test(`2412 after a give-up the ${first} asks for the rematch first and a new match starts on the same link`, async ({ browser }) => {
      const [a, b] = await pauseMatch(browser, 'code');
      for (const p of [a.page, b.page]) await p.evaluate(() => window.__wbDebug!.setScore([2, 1]));
      await giveUpFrom(b.page);
      await settleAndPaint(a, b);
      await bothEnded(a, b);
      const [one, two] = first === 'giver' ? [b, a] : [a, b];
      await one.page.click('#oe-rematch');
      await advanceBoth([a.page, b.page], 32, 16);   // paint the ask on the driven clock
      await expect(one.page.locator('#oe-rematch')).toBeDisabled();
      await expect(one.page.locator('#oe-rematch')).toHaveText('Warte auf Gegner …');
      await two.page.click('#oe-rematch');
      // The handshake of the new match needs the app clock: drive it until both run.
      await driveUntil([a.page, b.page], async () => (await Promise.all([a.page, b.page].map(phase))).every(ph => ph === 'playing'), 0);
      await advanceBoth([a.page, b.page], 32, 16);   // paint the new match over the end board
      for (const p of [a.page, b.page]) await expect(p.locator('#online-end')).toHaveJSProperty('hidden', true);
      await driveUntil([a.page, b.page], async () => (await Promise.all([a.page, b.page].map(p => p.evaluate(() => window.__wbDebug!.online.checksum(59))))).every(c => c !== null), 0);
      const [ca, cb] = await Promise.all([a, b].map(s => s.page.evaluate(() => window.__wbDebug!.online.checksum(59))));
      expect(ca).not.toBeNull();
      expect(ca).toBe(cb);
      expect([...a.errors, ...b.errors]).toEqual([]);
    });
  }

  test('2412 a ranked match offers no rematch after a give-up, on either side', async ({ browser }) => {
    const [a, b] = await pauseMatch(browser, 'code');
    for (const p of [a.page, b.page]) await p.evaluate(() => { window.__wbDebug!.online.setRanked(); window.__wbDebug!.setScore([2, 1]); });
    await giveUpFrom(b.page);
    await settleAndPaint(a, b);
    await bothEnded(a, b);
    for (const p of [a.page, b.page]) {
      await expect(p.locator('#oe-rematch')).toBeDisabled();
      await expect(p.locator('#oe-rematch')).toHaveText('Rematch');
      await expect(p.locator('#oe-note')).toContainText('Ranked: keine Revanche möglich.');
    }
    await expect(b.page.locator('#oe-note')).toContainText('Du hast aufgegeben: Niederlage gewertet');
    await expect(a.page.locator('#oe-note')).toContainText('Gegner hat aufgegeben: Sieg gewertet');
    expect([...a.errors, ...b.errors]).toEqual([]);
  });

  test('2412 a lost connection after points still reads as a lost connection, not as a give-up', async ({ browser }) => {
    // #2749: 601 driven 100 ms steps of rAF and timers took 31 to 54 s at load 10 to 16 and 1.2 to 1.6 min at load 50 to 55.
    test.setTimeout(240_000);
    const [a, b] = await pauseMatch(browser, 'code');
    for (const p of [a.page, b.page]) await p.evaluate(() => window.__wbDebug!.setScore([3, 2]));
    // Both keep their seat and no path is found: only then nobody is known to have left. Not `setOffline`: there Chromium answers the
    // server's pings only until the server sends the page something, so the seat went or stayed by chance (#2931).
    for (const p of [a.page, b.page]) await p.evaluate(() => { RTCPeerConnection.prototype.addIceCandidate = () => Promise.resolve(); });
    await b.page.evaluate(() => window.__wbDebug!.online.dropLink());
    await expect.poll(() => phase(a.page)).toBe('reconnecting');
    await advanceBoth([a.page, b.page], 60_100);
    await expect.poll(() => phase(a.page)).toBe('ended');
    await advanceBoth([a.page, b.page], 32, 16);
    await expect(a.page.locator('#oe-note')).toContainText('ohne Wertung');
    await expect(a.page.locator('#oe-note')).not.toContainText('aufgegeben');
    await expect(a.page.locator('#oe-newroom')).toBeVisible();
    expect(a.errors).toEqual([]);
  });

  /** A running match of two fresh pages, the host `a` (Turbo, best of 3), after the first ticks. */
  async function runningMatch(browser: Browser, controlled = false): Promise<[Side, Side]> {
    const beforeLoad = controlled ? installPauseClock : undefined;
    const a = await openApp(browser, 'Anna', 0, {}, 'dist', beforeLoad);
    const b = await openApp(browser, 'Ben', 3, {}, 'dist', beforeLoad);
    await pair(a, b, turboBo3);
    if (controlled) await freezeBoth([a.page, b.page]);
    await a.page.click('#os-start');
    for (const p of [a.page, b.page]) await expect.poll(() => phase(p)).toBe('playing');
    if (controlled) {
      // No wall limit: 120 ticks need about 26 driven steps, and a busy machine took over 5 s for them (#2696).
      await driveWithin([a.page, b.page], async () => (await Promise.all([a.page, b.page].map(ticks))).every(t => t > 120), 10_000);
    } else {
      for (const p of [a.page, b.page]) await expect.poll(() => ticks(p)).toBeGreaterThan(120);
    }
    return [a, b];
  }
  const checksumAt = (page: Page, tick: number) => page.evaluate(t => window.__wbDebug!.online.checksum(t), tick);

  test('712 a peer flooding far-future ticks and syncs leaves the other tab running', async ({ browser }) => {
    // Taps every data channel the app sends on, and records the long tasks of the page.
    const tap = async (page: Page): Promise<void> => { await page.addInitScript(() => {
      const w = window as unknown as { __dc: RTCDataChannel[]; __out: string[]; __long: number[] };
      w.__dc = []; w.__out = []; w.__long = [];
      const send = RTCDataChannel.prototype.send;
      RTCDataChannel.prototype.send = function (this: RTCDataChannel, data: unknown) {
        if (!w.__dc.includes(this)) w.__dc.push(this);
        if (typeof data === 'string' && w.__out.length < 200) w.__out.push(data);
        (send as (this: RTCDataChannel, d: unknown) => void).call(this, data);
      } as RTCDataChannel['send'];
      new PerformanceObserver(list => { for (const e of list.getEntries()) w.__long.push(e.duration); }).observe({ type: 'longtask', buffered: true });
    }); };
    const a = await openApp(browser, 'Anna', 0, {}, 'dist', tap);
    const b = await openApp(browser, 'Ben', 3, {}, 'dist', tap);
    await pair(a, b, turboBo3);
    await a.page.click('#os-start');
    for (const p of [a.page, b.page]) await expect.poll(() => phase(p)).toBe('playing');
    for (const p of [a.page, b.page]) await expect.poll(() => ticks(p)).toBeGreaterThan(120);

    // B records long tasks, heap and the buffered bytes of its channel while A floods it for 10 s.
    await b.page.evaluate(() => {
      const w = window as unknown as { __dc: RTCDataChannel[]; __long: number[]; __probe: { buffered: number; heap: number[]; timer: number } };
      w.__long.length = 0;
      const heap = () => (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? 0;
      w.__probe = { buffered: 0, heap: [heap()], timer: 0 };
      w.__probe.timer = window.setInterval(() => {
        w.__probe.buffered = Math.max(w.__probe.buffered, ...w.__dc.filter(d => d.readyState === 'open').map(d => d.bufferedAmount));
        w.__probe.heap.push(heap());
      }, 100);
    });
    const ticksBefore = await ticks(b.page);
    const flood = await a.page.evaluate(() => new Promise<{ inputs: number; syncs: number }>(resolve => {
      const w = window as unknown as { __dc: RTCDataChannel[]; __out: string[] };
      const dc = w.__dc.find(d => d.readyState === 'open')!;
      const msgs = w.__out.map(s => JSON.parse(s) as { t: string; match?: number; frame?: unknown });
      const match = msgs.find(m => typeof m.match === 'number')!.match;
      const frame = msgs.find(m => m.t === 'input')!.frame;
      let tick = 1e9, inputs = 0, syncs = 0;
      const start = performance.now();
      const step = () => {
        if (performance.now() - start >= 10_000) { clearInterval(timer); resolve({ inputs, syncs }); return; }
        dc.send(JSON.stringify({ t: 'sync', match, next: 0, remoteNext: 0, verified: -1 })); syncs++;
        // Far-future frames, descending, as fast as the channel takes them.
        while (dc.bufferedAmount < 1 << 20) { dc.send(JSON.stringify({ t: 'input', tick: tick--, frame })); inputs++; }
      };
      const timer = setInterval(step, 20);   // 50 syncs per second
    }));
    const probe = await b.page.evaluate(() => {
      const w = window as unknown as { __long: number[]; __probe: { buffered: number; heap: number[]; timer: number } };
      clearInterval(w.__probe.timer);
      return { longTasks: w.__long.length, longestTask: Math.max(0, ...w.__long), maxBuffered: w.__probe.buffered, heapStart: w.__probe.heap[0]!, heapMax: Math.max(...w.__probe.heap) };
    });
    const advanced = (await ticks(b.page)) - ticksBefore;
    await test.info().attach('712-victim', { body: JSON.stringify({ ...flood, ...probe, advanced }, null, 2), contentType: 'application/json' });
    console.log('712 victim', JSON.stringify({ ...flood, ...probe, advanced }));
    expect(flood.inputs).toBeGreaterThan(10_000);
    expect(await phase(b.page)).toBe('playing');
    expect(advanced).toBeGreaterThan(200);   // B kept running through the flood
    expect(probe.longestTask).toBeLessThan(500);
    expect(probe.maxBuffered).toBeLessThan(256 * 1024);   // the syncs did not make B queue its history again and again
    expect(b.errors).toEqual([]);
  });

  test('settings return to the online pause menu and resume both sides with the same checksum', async ({ browser }) => {
    const [a, b] = await runningMatch(browser);
    await b.page.keyboard.press('Escape');
    await shown(b.page, '#m-pause');
    await b.page.click('#p-settings');
    await shown(b.page, '#m-settings');
    await expect.poll(() => phase(b.page)).toBe('paused-local');
    await expect.poll(() => phase(a.page)).toBe('paused-remote');
    await expect(a.page.locator('#online-pause')).toContainText('Gegner pausiert (Menü)');
    const standing = await ticks(a.page);
    await a.page.waitForTimeout(1000);   // real wait: a paused side must not tick while real time passes
    expect(Math.abs((await ticks(a.page)) - standing)).toBeLessThan(HOLD_SLACK);

    await b.page.click('#m-settings-back');
    await shown(b.page, '#m-pause');
    await expect(b.page.locator('#m-step1')).toBeHidden();
    await expect.poll(() => phase(a.page)).toBe('paused-remote');
    await b.page.click('#p-resume');
    for (const p of [a.page, b.page]) {
      await expect(p.locator('#menu')).toHaveClass(/hidden/);
      await expect(p.locator('#online-pause')).toBeHidden();
      await expect.poll(() => phase(p)).toBe('playing');
    }
    const checkpoint = Math.ceil((Math.max(standing, await ticks(b.page)) + 60) / 300) * 300 - 1;
    for (const p of [a.page, b.page]) await expect.poll(() => checksumAt(p, checkpoint), { timeout: 30_000 }).not.toBeNull();
    expect(await checksumAt(a.page, checkpoint)).toBe(await checksumAt(b.page, checkpoint));
    expect([...a.errors, ...b.errors]).toEqual([]);
  });

  test('the other side opens the menu: "Gegner pausiert (Menü)", no setup in the pause menu, and it goes on after the resume', async ({ browser }) => {
    const [a, b] = await runningMatch(browser);
    await b.page.keyboard.press('Escape');
    await expect(b.page.locator('#m-pause')).toHaveJSProperty('hidden', false);
    await expect(b.page.locator('#p-setup')).toHaveCount(0);
    await expect(b.page.locator('#p-overview')).toContainText('Best of 3');
    await expect(b.page.locator('#p-overview')).toContainText('Turbo · bis 10');
    await expect(b.page.locator('#p-main')).toHaveText('Aufgeben');
    await expect(a.page.locator('#online-pause')).toContainText('Gegner pausiert (Menü)');
    await expect.poll(() => phase(a.page)).toBe('paused-remote');
    const standing = await ticks(a.page);
    await a.page.waitForTimeout(1000);   // real wait: a paused side must not tick while real time passes
    expect(Math.abs((await ticks(a.page)) - standing)).toBeLessThan(HOLD_SLACK);
    await b.page.keyboard.press('Escape');
    await expect(a.page.locator('#online-pause')).toBeHidden();
    await expect.poll(() => phase(a.page)).toBe('playing');
    await expect.poll(() => ticks(a.page)).toBeGreaterThan(standing + 60);
    expect([...a.errors, ...b.errors]).toEqual([]);
  });

  for (const dropper of ['guest', 'host'] as const) {
    test(`the link of the ${dropper} drops: both rebuild it and go on with the same checksum`, async ({ browser }) => {
      // Controlled time: each step drives both pages until the state it waits for, so no wait depends on real time or load.
      // The "Verbindung unterbrochen" note is not asserted here: a local relink is over within a frame, so the render loop
      // can skip the whole window and no spec can hold it open without a hook (the text is covered in tests/unit/ui).
      const [a, b] = await runningMatch(browser, true);
      const pages = [a.page, b.page];
      const drop = dropper === 'guest' ? b : a;
      await drop.page.evaluate(() => window.__wbDebug!.online.dropLink());
      // The drop is no synchronous phase change and a relink can pass `reconnecting` between two polls: the rebuilt
      // data channel (a second one on each page) is the safe wait for the relink. It is a native handshake in real time, so only
      // this wait has a wall limit; the later ones are limited in page time (#2745).
      const wire = () => Promise.all(pages.map(p => p.evaluate(() => ({ links: window.__peerWire.links(), open: window.__peerWire.open() }))));
      await driveUntil(pages, async () => (await wire()).every(w => w.links >= 2 && w.open) && (await Promise.all(pages.map(phase))).every(q => q === 'playing'), 12_000);
      await driveWithin(pages, async () => (await Promise.all(pages.map(p => p.locator('#online-pause').isHidden()))).every(Boolean), 5_000);
      await driveWithin(pages, async () => (await Promise.all(pages.map(p => checksumAt(p, 899)))).every(sum => sum !== null), 20_000);
      expect(await checksumAt(a.page, 899)).toBe(await checksumAt(b.page, 899));
      expect([...a.errors, ...b.errors]).toEqual([]);
    });
  }

  test.describe('quick match', () => {
    const wobble = (page: Page, name: string) => page.evaluate(n => {
      const id = (JSON.parse(localStorage.getItem('bv.identities')!) as { id: string }[])[0]!.id;
      const st = JSON.parse(localStorage.getItem(`bv.stats.${id}`) ?? '{}') as { wins?: number; losses?: number };
      return { name: n, wins: st.wins ?? 0, losses: st.losses ?? 0 };
    }, name);
    const quick = quickMatch;
    /**
     * A player whose page clock runs in real time until a step moves it (before the first load, like `syncUntil` in the account suite):
     * the 20 s wait for the quick-match alternatives passes on that clock instead of 20 real seconds. Only this page's timers jump;
     * the signalling socket, the matchmaking and every other peer keep their real time.
     */
    const openSkippable = (browser: Browser, name: string, nth: number, options: Parameters<typeof openApp>[3] = {}) =>
      openApp(browser, name, nth, options, 'dist', page => page.clock.install());
    /** Right after the Quick click: the offer is not there halfway through the wait and is there once the wait has passed. */
    const waitForAlternatives = async (page: Page, offered = '#os-bot') => {
      // Half the wait, so a slow runner between the click and this step cannot overshoot the 20 s by itself.
      await page.clock.fastForward(QUICK_ALTERNATIVES_MS / 2);
      await expect(page.locator(offered)).toBeHidden();
      await page.clock.fastForward(QUICK_ALTERNATIVES_MS / 2 + 500);
      await expect(page.locator(offered)).toBeVisible();
    };

    for (const locale of ['de-DE', 'en-US']) {
      test(`quick bar buttons and menu stay independently reachable on phones (${locale})`, async ({ browser }) => {
        const a = await openSkippable(browser, 'Anna', 0, { locale, hasTouch: true, viewport: { width: 393, height: 851 } });
        const b = await openApp(browser, 'Ben', 3);
        await quick(a.page);
        await waitForAlternatives(a.page);
        await a.page.locator('#os-bot').tap();
        await expect(a.page.locator('#online-quick-bar')).toBeVisible();

        const measure = async (state: string) => {
          for (const width of [320, 360, 393, 480, 481, 600, 768, 844, 900, 901, 1280]) {
            await a.page.setViewportSize({ width, height: 851 });
            // The app coalesces resize events into a frame. Measure the settled surface.
            await expect.poll(() => a.page.locator('#c').evaluate(c => c.getBoundingClientRect().width)).toBe(width);
            const metrics = await a.page.evaluate(() => {
              const menu = document.querySelector('#menubtn')!.getBoundingClientRect();
              return [...document.querySelectorAll<HTMLButtonElement>('#online-quick-bar button')]
                .filter(button => !button.hidden).map(button => {
                  const r = button.getBoundingClientRect();
                  // The drawn 32px box is the touch target.
                  const top = r.top, bottom = r.bottom;
                  const overlap = Math.max(0, Math.min(r.right, menu.right) - Math.max(r.left, menu.left))
                    * Math.max(0, Math.min(bottom, menu.bottom) - Math.max(top, menu.top));
                  const hit = (x: number, y: number) => button.contains(document.elementFromPoint(x, y));
                  return {
                    id: button.id, overlap, left: r.left, right: r.right,
                    top, bottom, fitsText: button.scrollWidth <= button.clientWidth,
                    reachable: [r.left + 4, r.x + r.width / 2, r.right - 4].every(x => hit(x, r.y + r.height / 2)),
                  };
                });
            });
            console.log(JSON.stringify({ locale, state, width, buttons: metrics }));
            if (width === 393) {
              const path = test.info().outputPath(`${state}.png`);
              await a.page.screenshot({ path });
              await test.info().attach(state, { path, contentType: 'image/png' });
            }
            for (const button of metrics) {
              const label = `${locale} ${state} ${width}px ${button.id}`;
              expect.soft(button.overlap, `${label}: menu overlap in px²`).toBe(0);
              expect.soft(button.left, `${label}: left edge`).toBeGreaterThanOrEqual(0);
              expect.soft(button.right, `${label}: right edge`).toBeLessThanOrEqual(width);
              expect.soft(button.top, `${label}: top edge`).toBeGreaterThanOrEqual(0);
              expect.soft(button.bottom, `${label}: bottom edge`).toBeLessThanOrEqual(851);
              expect.soft(button.fitsText, `${label}: full button label`).toBe(true);
              expect.soft(button.reachable, `${label}: hit targets`).toBe(true);
            }
          }
        };
        await measure('searching');
        await quick(b.page);
        await expect(a.page.locator('#oq-play')).toBeVisible({ timeout: 20_000 });
        await measure('found');

        // A toolbar/zoom change can narrow only the visual viewport, leaving CSS vw
        // and media queries at the layout width. Keep the real viewport event boundary.
        await a.page.setViewportSize({ width: 1280, height: 851 });
        for (const width of [320, 360, 480, 844, 901]) {
          await a.page.evaluate(width => {
            const v = visualViewport!;
            for (const [key, value] of Object.entries({ width, height: 600, offsetLeft: 24, offsetTop: 40 })) {
              Object.defineProperty(v, key, { value, configurable: true });
            }
            v.dispatchEvent(new Event('resize'));
          }, width);
          await expect.poll(() => a.page.locator('#c').evaluate(c => c.getBoundingClientRect().width)).toBe(width);
          const bounds = await a.page.evaluate(() => {
            const menu = document.querySelector('#menubtn')!.getBoundingClientRect();
            return [...document.querySelectorAll<HTMLButtonElement>('#online-quick-bar button')]
              .filter(b => !b.hidden).map(b => {
                const r = b.getBoundingClientRect();
                const top = r.top, bottom = r.bottom;
                return { id: b.id, left: r.left, right: r.right,
                  overlap: Math.max(0, Math.min(r.right, menu.right) - Math.max(r.left, menu.left))
                    * Math.max(0, Math.min(bottom, menu.bottom) - Math.max(top, menu.top)),
                  reachable: b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)),
                  fitsText: b.scrollWidth <= b.clientWidth };
              });
          });
          console.log(JSON.stringify({ locale, state: 'visual-viewport', width, buttons: bounds }));
          for (const b of bounds) {
            expect.soft(b.left, `${width}px visible left ${b.id}`).toBeGreaterThanOrEqual(24);
            expect.soft(b.right, `${width}px visible right ${b.id}`).toBeLessThanOrEqual(24 + width);
            expect.soft(b.overlap, `${width}px visible menu overlap ${b.id}`).toBe(0);
            expect.soft(b.reachable, `${width}px visible hit target ${b.id}`).toBe(true);
            expect.soft(b.fitsText, `${width}px visible label ${b.id}`).toBe(true);
          }
        }
        await a.page.evaluate(() => {
          const v = visualViewport!;
          for (const key of ['width', 'height', 'offsetLeft', 'offsetTop']) Reflect.deleteProperty(v, key);
          v.dispatchEvent(new Event('resize'));
        });

        await a.page.setViewportSize({ width: 393, height: 851 });
        await expect.poll(() => a.page.locator('#c').evaluate(c => c.getBoundingClientRect().width)).toBe(393);
        const menu = (await a.page.locator('#menubtn').boundingBox())!;
        await a.page.touchscreen.tap(menu.x + 5, menu.y + 20);
        await shown(a.page, '#m-pause');
        await a.page.locator('#p-resume').tap();
        await expect(a.page.locator('#oq-play')).toBeVisible();
        if (locale === 'de-DE') await a.page.locator('#oq-cancel').tap();
        else {
          await a.page.locator('#oq-play').tap();
          await expect.poll(() => phase(a.page), { timeout: 20_000 }).toBe('playing');
        }
        await expect(a.page.locator('#online-quick-bar')).toBeHidden();
        expect([...a.errors, ...b.errors]).toEqual([]);
      });
    }

    test('one search indicator at the top of the bot match and of the home screen; Cancel by keyboard ends the search there (#1719)', async ({ browser }) => {
      test.setTimeout(150_000);
      const a = await openSkippable(browser, 'Anna', 0, { hasTouch: true });
      const sizes = [[320, 568], [844, 390], [1280, 720]] as const;
      const resize = async (width: number, height: number) => {
        await a.page.setViewportSize({ width, height });
        await expect.poll(() => a.page.locator('#c').evaluate(c => c.getBoundingClientRect().width)).toBe(width);
        // The bar reads the new fit in its next frame render.
        await a.page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
      };
      const box = (sel: string) => a.page.locator(sel).evaluate(e => { const r = e.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; });
      type Box = Awaited<ReturnType<typeof box>>;
      /** Free space between two boxes: the larger of the horizontal and vertical gaps; negative when they overlap. */
      const gap = (p: Box, q: Box) => Math.max(q.left - p.right, p.left - q.right, q.top - p.bottom, p.top - q.bottom);
      /** Each visible button of the indicator is the topmost element at its centre: nothing covers it. */
      const topmost = () => a.page.evaluate(() => [...document.querySelectorAll<HTMLButtonElement>('#online-quick-bar button')]
        .filter(b => !b.hidden).map(b => {
          const r = b.getBoundingClientRect();
          return b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
        }));
      const shoot = async (name: string) => {
        const path = test.info().outputPath(`${name}.png`);
        await a.page.screenshot({ path });
        await test.info().attach(name, { path, contentType: 'image/png' });
      };

      await quick(a.page);
      await waitForAlternatives(a.page);
      await a.page.click('#os-bot');
      await expect(a.page.locator('#menu')).toHaveClass(/hidden/);
      await expect(a.page.locator('#oq-text')).toHaveText('Suche Gegner …');
      await inPlay(a.page);
      // In the match: at the top, clear of the score block (the box the HUD draws, passed to the bar) and of the menu button.
      for (const [width, height] of sizes) {
        await resize(width, height);
        const bar = await box('#online-quick-bar');
        const score = await a.page.evaluate(() => { const s = document.documentElement.style; return { left: parseFloat(s.getPropertyValue('--oq-score-left')), bottom: parseFloat(s.getPropertyValue('--oq-score-bottom')) }; });
        const dock = await a.page.locator('#online-quick-bar').getAttribute('data-dock');
        const scoreBox = { left: score.left, right: width - score.left, top: 0, bottom: score.bottom };
        const gaps = { score: gap(bar, scoreBox), menu: gap(bar, await box('#menubtn')) };
        console.log(JSON.stringify({ where: 'match', width, height, dock, bar, gaps }));
        await shoot(`match-${width}x${height}`);
        expect.soft(bar.top, `${width}x${height} match: at the top`).toBeLessThan(height / 3);
        expect.soft(bar.bottom - bar.top, `${width}x${height} match: small`).toBeLessThanOrEqual(40);
        expect.soft(gaps.score, `${width}x${height} match: gap to the score`).toBeGreaterThanOrEqual(8);
        expect.soft(gaps.menu, `${width}x${height} match: gap to the menu button`).toBeGreaterThanOrEqual(8);
        expect.soft(await topmost(), `${width}x${height} match: buttons on top`).toEqual([true]);
      }
      await resize(1280, 720);

      // The bot wins at once: the idle player loses the next point. Then leave to the home screen.
      await a.page.evaluate(() => window.__wbDebug!.setScore([0, 14]));
      await expect(a.page.locator('#go-exit')).toBeVisible({ timeout: 30_000 });
      await a.page.click('#go-exit');
      await shown(a.page, '#m-step1');
      await expect(a.page.locator('#oq-text')).toHaveText('Suche Gegner …');
      // On the home screen: in front of it, clear of the profile pill, the gold, the settings, the news and replays icons and the row with the event and Again.
      const controls = ['#m-profile1', '#m-gold', '#settings-button', '#m-news-icon', '#m-replays1', '.home-quick'];
      for (const [width, height] of sizes) {
        await resize(width, height);
        const bar = await box('#online-quick-bar');
        const gaps: Record<string, number> = {};
        for (const sel of controls) if (await a.page.locator(sel).isVisible()) gaps[sel] = gap(bar, await box(sel));
        console.log(JSON.stringify({ where: 'home', width, height, bar, gaps }));
        await shoot(`home-${width}x${height}`);
        expect.soft(bar.top, `${width}x${height} home: at the top`).toBeLessThan(height / 3);
        for (const [sel, g] of Object.entries(gaps)) expect.soft(g, `${width}x${height} home: gap to ${sel}`).toBeGreaterThanOrEqual(8);
        expect.soft(await topmost(), `${width}x${height} home: buttons in front of the screen`).toEqual([true]);
      }
      await resize(1280, 720);
      expect(await topmost()).toEqual([true]);
      // Keyboard: Tab reaches Cancel on the home screen, Enter ends the search.
      let reached = false;
      for (let i = 0; i < 40 && !reached; i++) {
        await a.page.keyboard.press('Tab');
        reached = await a.page.evaluate(() => document.activeElement?.id === 'oq-cancel');
      }
      expect(reached, 'Tab reaches #oq-cancel on the home screen').toBe(true);
      await a.page.keyboard.press('Enter');
      await expect(a.page.locator('#online-quick-bar')).toBeHidden();
      await shown(a.page, '#m-step1');
      expect(await phase(a.page)).toBe('idle');
      expect(a.errors).toEqual([]);
    });

    test('the search indicator keeps clear of the game-over board, the menu cards, the wardrobe and the toasts (#1719)', async ({ browser }) => {
      test.setTimeout(150_000);
      const a = await openSkippable(browser, 'Anna', 0);
      const sizes = [[320, 568], [844, 390]] as const;
      const resize = async (width: number, height: number) => {
        await a.page.setViewportSize({ width, height });
        await expect.poll(() => a.page.locator('#c').evaluate(c => c.getBoundingClientRect().width)).toBe(width);
        await a.page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
        // A panel that just opened still grows in; the pill's dot pulses for ever and is not waited for.
        await a.page.evaluate(() => Promise.all(document.getAnimations().filter(an => an.effect?.getTiming().iterations !== Infinity).map(an => an.finished)));
      };
      /** The pill, the title ribbon of the open panel and where the toast stack starts (its `top`, also while it shows no toast). */
      const measure = (ribbon: string, panelSel: string) => a.page.evaluate(([sel, panelSel]) => {
        const rect = (e: Element) => { const r = e.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; };
        const bar = rect(document.querySelector('#online-quick-bar')!), title = rect(document.querySelector(sel)!);
        // Toasts stack downwards from the top of #toast: it must start under the pill, or the first toast covers it.
        // Award notices (.achtoast) have their own place on narrow screens; read both kinds and keep the higher one.
        const toast = document.querySelector<HTMLElement>('#toast')!, award = toast.classList.contains('achtoast');
        const topOf = (on: boolean) => { toast.classList.toggle('achtoast', on); return parseFloat(getComputedStyle(toast).top); };
        const toastTop = Math.min(topOf(false), topOf(true));
        toast.classList.toggle('achtoast', award);
        const gap = (p: typeof bar, q: typeof bar) => Math.max(q.left - p.right, p.left - q.right, q.top - p.bottom, p.top - q.bottom);
        const cancel = document.querySelector('#oq-cancel')!.getBoundingClientRect();
        // The panel itself and every visible control in it stay out of the pill's box.
        const panel = document.querySelector(panelSel)!;
        const hits = [...panel.querySelectorAll<HTMLElement>('button, input, select, label, a[href], .chip, [role="button"], [tabindex]')]
          .filter(e => e.getClientRects().length > 0).map(e => {
            // A category scrolled out of its strip (#2934) is not on screen: only what the strip shows counts.
            const r = rect(e), strip = e.closest('.cat-nav');
            if (!strip || strip === e) return { e, r };
            const s = rect(strip);
            return { e, r: { left: Math.max(r.left, s.left), top: Math.max(r.top, s.top), right: Math.min(r.right, s.right), bottom: Math.min(r.bottom, s.bottom) } };
          }).filter(({ r }) => r.right > r.left && r.bottom > r.top)
          .filter(({ r }) => Math.min(r.right, bar.right) > Math.max(r.left, bar.left) && Math.min(r.bottom, bar.bottom) > Math.max(r.top, bar.top))
          .map(({ e }) => e.id || e.className);
        return { bar, title, toastTop, hits, gaps: { title: gap(bar, title), panel: gap(bar, rect(panel)), toast: toastTop - bar.bottom },
          cancelOnTop: document.querySelector('#oq-cancel')!.contains(document.elementFromPoint(cancel.x + cancel.width / 2, cancel.y + cancel.height / 2)) };
      }, [ribbon, panelSel] as const);
      const check = async (where: string, ribbon: string, panelSel: string) => {
        for (const [width, height] of sizes) {
          await resize(width, height);
          const m = await measure(ribbon, panelSel);
          console.log(JSON.stringify({ where, width, height, ...m }));
          expect.soft(m.gaps.title, `${where} ${width}x${height}: gap to the title ribbon`).toBeGreaterThanOrEqual(8);
          expect.soft(m.gaps.panel, `${where} ${width}x${height}: gap to the panel`).toBeGreaterThanOrEqual(8);
          expect.soft(m.hits, `${where} ${width}x${height}: panel controls under the pill`).toEqual([]);
          expect.soft(m.gaps.toast, `${where} ${width}x${height}: gap to the toast stack`).toBeGreaterThanOrEqual(8);
          expect.soft(m.cancelOnTop, `${where} ${width}x${height}: Cancel on top`).toBe(true);
        }
      };

      await quick(a.page);
      await waitForAlternatives(a.page);
      await a.page.click('#os-bot');
      await inPlay(a.page);
      await resize(320, 568);
      await a.page.evaluate(() => window.__wbDebug!.setScore([0, 14]));
      await expect(a.page.locator('#go-exit')).toBeVisible({ timeout: 30_000 });
      await check('game over', '#gameover .ptitle', '#gameover .board');
      await a.page.click('#go-exit');
      await shown(a.page, '#m-step1');
      // The wardrobe sets its own panel padding and height (wardrobe.css): it must take the same floor.
      await a.page.click('#m-inv1');
      await shown(a.page, '#m-inventory');
      await check('wardrobe', '#cardwrap > .ptitle', '#cardwrap');
      // Settings by its route: the wardrobe has no settings button, and going back to home first ends the search
      // (leavesRoomOnNavigation; Settings is one of the routes that keep it).
      await a.page.evaluate(() => { location.hash = '#/settings'; });
      await shown(a.page, '#m-settings');
      await check('settings card', '#cardwrap > .ptitle', '#cardwrap');
      expect(a.errors).toEqual([]);
    });

    test('a match found while the player is on the home screen: the indicator shows the seconds and Play starts the online match (#1719)', async ({ browser }) => {
      test.setTimeout(150_000);
      const a = await openSkippable(browser, 'Anna', 0), b = await openApp(browser, 'Ben', 3);
      await quick(a.page);
      await waitForAlternatives(a.page);
      await a.page.click('#os-bot');
      await expect(a.page.locator('#menu')).toHaveClass(/hidden/);
      // Escape opens the pause menu over the bot match; Leave goes to the home screen with the search still running.
      await a.page.keyboard.press('Escape');
      await shown(a.page, '#m-pause');
      await a.page.click('#p-main');
      await shown(a.page, '#m-step1');
      await expect(a.page.locator('#oq-text')).toHaveText('Suche Gegner …');
      await quick(b.page);
      await expect(a.page.locator('#oq-text')).toHaveText(/^Ben · \d+ s$/, { timeout: 20_000 });
      await a.page.locator('#oq-play').click();
      for (const p of [a.page, b.page]) await expect.poll(() => phase(p), { timeout: 20_000 }).toBe('playing');
      await expect(a.page.locator('#menu')).toHaveClass(/hidden/);
      await expect(a.page.locator('#online-quick-bar')).toBeHidden();
      expect([...a.errors, ...b.errors]).toEqual([]);
    });

    test('two strangers find each other without a code or a kickoff, play, record the result and rematch', async ({ browser }) => {
      // The app clock is driven, so both sides apply the score at the same tick. Set in real time on two pages, the writes land
      // on different ticks under load, the next checkpoint differs and the match ends as a desync (no result, 0:0 stored).
      const [a, b] = await pauseMatch(browser, 'quick', 'dist', pages => Promise.all(pages.map(pinQuestBoard)).then(() => undefined));
      const pages = [a.page, b.page];
      for (const p of pages) await p.evaluate(() => window.__wbDebug!.setScore([14, 0]));
      await driveUntil(pages, async () => (await Promise.all(pages.map(p => p.evaluate(() => window.__wbDebug!.online.checksum())))).every(sum => sum !== null), 0);
      const [sa, sb] = await Promise.all(pages.map(p => p.evaluate(() => window.__wbDebug!.online.checksum())));
      expect(sa).toBe(sb);
      await driveUntil(pages, async () => (await Promise.all(pages.map(p => p.locator('#online-end').evaluate(e => !(e as HTMLElement).hidden)))).every(Boolean), 0);
      const [ra, rb] = await Promise.all([wobble(a.page, 'a'), wobble(b.page, 'b')]);
      expect([ra.wins + rb.wins, ra.losses + rb.losses]).toEqual([1, 1]);
      expect(ra.wins + ra.losses).toBe(1);
      const rewards = await Promise.all([storedResult(a.page), storedResult(b.page)]);
      expect(rewards.every(r => r.xp > 0)).toBe(true);
      // Standard 15:0: 15 points + 5 for the won set + 10 for the match, plus 40 level gold: the winner reaches level 2 (20 x level, #943).
      // Both profiles are fresh, so the winner also earns the flat 100 gold first-win bonus (#2165).
      // The driven clock lets the idle loser score a point of its own (a serve landing on the other side): that point pays 1 gold
      // and 2 XP (XP_PER_POINT, GOLD_PER_POINT). Gold per point is the one rule, so the loser's gold equals the XP above the game base / 2.
      const winner = rewards.find(r => r.wins === 1)!, loser = rewards.find(r => r.losses === 1)!;
      expect(winner.gold).toBe(30 + 40 + 100);
      expect(loser.gold).toBe((loser.xp - XP_PER_GAME) / XP_PER_POINT);
      for (const p of [a.page, b.page]) await expect(p.locator('#oe-rewards')).toBeHidden();

      await a.page.click('#oe-rematch');
      await b.page.click('#oe-rematch');
      await driveUntil(pages, async () => (await Promise.all(pages.map(async p => (await p.locator('#online-end').evaluate(e => (e as HTMLElement).hidden)) && (await phase(p)) === 'playing'))).every(Boolean), 0);
      expect([...a.errors, ...b.errors]).toEqual([]);
    });

    test('two sides on different builds keep searching', async ({ browser }) => {
      const a = await openApp(browser, 'Anna', 0), b = await openApp(browser, 'Ben', 3);
      await b.page.evaluate(() => window.__wbDebug!.online.setBuild('000000000000'));
      await quick(a.page); await quick(b.page);
      await a.page.waitForTimeout(3000);   // real wait: nothing happens, the test shows that the sides stay unpaired for a while
      for (const p of [a.page, b.page]) await expect(p.locator('#os-title')).toHaveText('Suche Gegner …');
      expect([...a.errors, ...b.errors]).toEqual([]);
    });

    test('after 20 s: share and bot without an address-bar room code; the bot match runs, the bar finds the opponent, PLAY starts the online match', async ({ browser }) => {
      test.setTimeout(150_000);
      const a = await openSkippable(browser, 'Anna', 0), b = await openApp(browser, 'Ben', 3);
      await quick(a.page);
      expect(new URL(a.page.url()).searchParams.has('room')).toBe(false);
      // Cancel pops the search entry: back on the play screen, focus on Quick-Match, no new history entry (#1426).
      const entries = await a.page.evaluate(() => history.length);
      await a.page.click('#os-back');
      await shown(a.page, '#m-sub');
      await expect(a.page.locator('#oc-quick')).toBeFocused();
      expect(await a.page.evaluate(() => history.length)).toBe(entries);
      expect(new URL(a.page.url()).hash).toBe('#/play');
      await a.page.goBack();
      await shown(a.page, '#m-step1');
      // Retrying the search must also keep the quick-room code out of the address bar.
      await quick(a.page);
      expect(new URL(a.page.url()).searchParams.has('room')).toBe(false);
      await expect(a.page.locator('#os-copy')).toBeHidden();
      await expect(a.page.locator('#os-bot')).toBeHidden();
      await waitForAlternatives(a.page);
      await expect(a.page.locator('#os-copy')).toBeVisible();
      await expect(a.page.locator('#os-code')).toHaveText(/^[A-HJ-NP-Z2-9]{4}$/);
      const sharedCode = (await a.page.locator('#os-code').textContent())!;
      await a.page.evaluate(() => {
        Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
        Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (url: string) => {
          (window as unknown as { __quickSharedLink: string }).__quickSharedLink = url;
        } } });
      });
      await a.page.click('#os-copy');
      await expect.poll(() => a.page.evaluate(() => (window as unknown as { __quickSharedLink?: string }).__quickSharedLink)).toContain(`?room=${sharedCode}`);
      expect(new URL(a.page.url()).searchParams.has('room')).toBe(false);

      await a.page.click('#os-bot');
      await expect(a.page.locator('#menu')).toHaveClass(/hidden/);
      await expect(a.page.locator('#online-quick-bar')).toBeVisible();
      await expect(a.page.locator('#oq-text')).toHaveText('Suche Gegner …');

      // The bar takes no focus: Space still makes the blob jump (y falls below its standing height).
      await inPlay(a.page);   // the 3-2-1 and the serve of the bot match are over
      const ground = await a.page.evaluate(() => window.__wbDebug!.online.blobY(0));
      await a.page.keyboard.press('Space');
      await expect.poll(() => a.page.evaluate(g => window.__wbDebug!.online.blobY(0) < g - 5, ground), { timeout: 2000 }).toBe(true);

      await quick(b.page);
      await expect(a.page.locator('#oq-text')).toHaveText(/^Ben · \d+ s$/, { timeout: 20_000 });
      await a.page.click('#oq-play');
      for (const p of [a.page, b.page]) await expect.poll(() => phase(p), { timeout: 20_000 }).toBe('playing');
      await expect(a.page.locator('#online-quick-bar')).toBeHidden();
      for (const p of [a.page, b.page]) expect(new URL(p.url()).searchParams.has('room')).toBe(false);
      for (const p of [a.page, b.page]) await expect.poll(() => p.evaluate(() => window.__wbDebug!.online.checksum()), { timeout: 30_000 }).not.toBeNull();
      const [sa, sb] = await Promise.all([a, b].map(s => s.page.evaluate(() => window.__wbDebug!.online.checksum())));
      expect(sa).toBe(sb);
      expect(await ticks(a.page)).toBeGreaterThanOrEqual(600);
      expect([...a.errors, ...b.errors]).toEqual([]);
    });

    test('a friend opens ?room=CODE without a profile, finishes the onboarding and is paired; the address keeps room until leaving', async ({ browser }) => {
      test.setTimeout(150_000);
      const a = await openSkippable(browser, 'Anna', 0);
      await quick(a.page);
      await waitForAlternatives(a.page, '#os-copy');
      const code = (await a.page.locator('#os-code').textContent())!;

      const { page, errors } = await openPage(browser);
      await page.goto(`${appUrl()}&room=${code}`);
      await page.evaluate(() => localStorage.clear());
      await page.goto(`${appUrl()}&room=${code}`);
      await shown(page, '#m-onboard');
      expect(page.url()).toContain(`room=${code}`);
      await submitOnboarding(page, 'Ben');
      for (const p of [a.page, page]) await expect.poll(() => phase(p), { timeout: 30_000 }).toBe('playing');
      expect(page.url()).toContain(`room=${code}`);
      expect(new URL(a.page.url()).searchParams.has('room')).toBe(false);
      expect(page.url()).toContain('wbdebug=1');
      expect([...a.errors, ...errors]).toEqual([]);
    });

    test('quick match and the code field are reachable on a phone in landscape', async ({ browser }) => {
      const a = await openApp(browser, 'Anna', 0, { hasTouch: true, viewport: { width: 844, height: 390 } });
      const openOnline = async (page: Page) => { await openPlay(page); await showTile(page, '#oc-quick'); };
      for (const [open, sel] of [[openOnline, '#oc-quick'], [async (page: Page) => { await openLobby(page); await page.click('#ol-tab-join'); }, '#ol-join']] as const) {
        await open(a.page);
        await a.page.locator(sel).scrollIntoViewIfNeeded();
        await expect(a.page.locator(sel)).toBeInViewport();
      }
      expect(a.errors).toEqual([]);
    });
  });
});

test('260 bounded rollback is visible through a profiled real WebRTC channel', async ({ browser }) => {
  test.setTimeout(90_000);
  const a = await openApp(browser, 'Rollback A', 0), b = await openApp(browser, 'Rollback B', 3);
  // The stall must outlast the eight predicted ticks, or the page never waits: at 5 frames a second 300 ms were too short (#2696).
  for (const p of [a.page, b.page]) await p.evaluate(() => window.__wbDebug!.online.setProfile?.({ delayMs: 50, stallMs: 1500, every: 120 }));
  await pair(a, b, async () => {}); await a.page.click('#os-start');
  for (const p of [a.page, b.page]) await expect.poll(() => phase(p)).toBe('playing');
  const tap = await a.page.evaluate(async () => {
    const api = window.__wbDebug!.online;
    // Wait for a stall in live play and press the key in the same page task. The profile stalls every 120th input, so the first stall
    // is inside the 180 countdown ticks, where the sim drops all input: a press there never jumps (#2696). Which stall a poll from the
    // test process caught was a matter of timing. The limit is sim ticks (five stalls): a starved page runs few ticks per second.
    await new Promise<void>((resolve, reject) => {
      const check = () => {
        if (api.netStats()?.waiting && api.world().phase === 'play') resolve();
        else if (api.ticks() > 660) reject(new Error('no profiled stall in live play'));
        else requestAnimationFrame(check);
      };
      check();
    });
    const started = performance.now(), startTick = api.ticks();
    dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW', bubbles: true }));
    dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW', bubbles: true }));
    const samples: { tick: number; y: number; waiting: boolean; at: number }[] = [];
    const sample = () => samples.push({ tick: api.ticks(), y: api.world().blobs[0]!.y, waiting: api.netStats()!.waiting, at: performance.now() - started });
    // Sampled in the press task itself: the stall is still on there. A first sample taken in a later frame can come after the 300 ms
    // wall-clock stall has ended when the page is starved.
    sample();
    // The window is 72 sim ticks after the press (the old 1200 ms of wall time), not wall time: a starved page runs few ticks per second
    // and may not reach the jump inside a wall-clock window. The wall limit only ends a page that no longer ticks.
    await new Promise<void>((resolve, reject) => {
      const observe = () => { sample();
        if (api.ticks() - startTick >= 72) resolve(); else if (performance.now() - started > 20_000) reject(new Error('the sim stopped ticking')); else requestAnimationFrame(observe); };
      requestAnimationFrame(observe);
    });
    return samples;
  });
  const jumps = tap.filter((s, i) => s.y < 500 && (i === 0 || tap[i - 1]!.y === 500));
  expect(jumps).toHaveLength(1);
  expect(tap.some(s => s.waiting)).toBe(true);
  expect([...a.errors, ...b.errors]).toEqual([]);
});

// The second run delays the start so that a plane from the menu flies through the ball's path: menu scenery stays into the match, and
// how far it got depends on how long the page was open. It must never be sampled as the ball (#2799).
for (const plane of [false, true]) test(plane ? '260 rendered free flight samples the ball, not a menu plane that a late start carries across it'
  : '260 rendered free flight and local input stay responsive through short ordered bursts', async ({ browser }) => {
  test.setTimeout(90_000);
  type FlightWindow = typeof window & { __flight: {
    sentNext: number;
    sentStart: boolean;
    rendered: { frame: number; x: number; y: number; at: number; blobX: number; predicted: number }[];
  } };
  const cfg = configFromRules({ mode: 'online', turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT } });
  // Install before navigation so timers, rAF and performance share one monotonic clock from app startup.
  const installClock = (page: Page) => page.clock.install();
  const a = await openApp(browser, 'Flight A', 0, {}, 'dist', installClock);
  const b = await openApp(browser, 'Flight B', 3, {}, 'dist', installClock);
  const pages = [a.page, b.page];
  for (const p of pages) await p.evaluate(ballR => {
    const api = window.__wbDebug!.online;
    api.setProfile({ delayMs: 50, stallMs: 67, every: 12 }); api.setFixture('flight');
    const state: FlightWindow['__flight'] = { sentNext: 0, sentStart: false, rendered: [] };
    (window as FlightWindow).__flight = state;
    const send = RTCDataChannel.prototype.send;
    RTCDataChannel.prototype.send = function(data: string | Blob | ArrayBuffer | ArrayBufferView<ArrayBuffer>) {
      Reflect.apply(send, this, [data]);
      if (typeof data === 'string') {
        const msg = JSON.parse(data) as { t: string; tick?: number };
        if (msg.t === 'input' && typeof msg.tick === 'number') state.sentNext = Math.max(state.sentNext, msg.tick + 1);
        if (msg.t === 'start') state.sentStart = true;
      }
    };
    const { translate, createRadialGradient } = CanvasRenderingContext2D.prototype;
    let near: { x: number; y: number } | null = null;
    CanvasRenderingContext2D.prototype.translate = function(x, y) {
      const { ball } = api.world();
      // The draw blends previous -> current tick, so the ball is a translate within one tick's travel of the sim ball.
      if (Math.hypot(x - ball.x, y - ball.y) < 30) near = { x, y };
      translate.call(this, x, y);
    };
    // Nearness alone does not name the ball: the HUD marker of a ball above the view (#2696), a plane, a kite or a gull can come nearer
    // to the sim ball than the blended ball, and where they are depends on the page's age (#2799). Only `drawBall` (src/render/ball.ts)
    // shades with this gradient, after its own translate, and only the court ball has the full radius (the marker is smaller).
    CanvasRenderingContext2D.prototype.createRadialGradient = function(x0, y0, r0, x1, y1, r1) {
      if (api.phase === 'playing' && near && x0 === -10 && y0 === -10 && r0 === 4 && r1 === ballR) {
        const w = api.world();
        state.rendered.push({ frame: w.frame, ...near, at: performance.now(), blobX: w.blobs[0]!.x, predicted: api.netStats()!.predictedTicks });
        near = null;
      }
      return createRadialGradient.call(this, x0, y0, r0, x1, y1, r1);
    };
  }, cfg.ballR);
  // Measure the real handshake normally, then remove wall-clock scheduling gaps from the flight itself.
  // The host draws the match seed when the guest connects. Seed 0 is the beach, the arena that shows every visitor.
  await pair(a, b, async page => { if (plane) await page.evaluate(() => { Math.random = () => 0; }); });
  await Promise.all(pages.map(async p => p.clock.pauseAt(await p.evaluate(() => Date.now() + 1000))));
  // Align both rAF phases before starting; profile timers then expire between their 16 ms frame boundaries.
  await Promise.all(pages.map(async p => p.clock.runFor(16 - (await p.evaluate(() => performance.now())) % 16)));
  const advance = async () => {
    // Four slices let real RTC callbacks deliver an expired profile timer before the next rAF runs.
    for (let slice = 0; slice < 4; slice++) {
      await Promise.all(pages.map(p => p.clock.runFor(4)));
      const sent = await Promise.all(pages.map(p => p.evaluate(() => {
        const { sentNext, sentStart } = (window as FlightWindow).__flight;
        return { sentNext, sentStart };
      })));
      if (sent[0]!.sentStart) await expect.poll(() => phase(b.page), {
        intervals: [1, 5, 10], message: 'deliver the profiled RTC start',
      }).toBe('playing');
      // Wait only for packets already sent below the profile queue; packets withheld by its
      // 50/67 ms timers remain withheld until a later clock advance.
      await Promise.all(pages.map((p, i) => expect.poll(
        () => p.evaluate(() => window.__wbDebug!.online.netStats()?.remoteNext ?? 0),
        { intervals: [1, 5, 10], message: 'deliver the other peer\'s already-sent RTC inputs' },
      ).toBeGreaterThanOrEqual(sent[1 - i]!.sentNext)));
    }
  };
  if (plane) {
    await a.page.evaluate(() => {
      const values = [0.4, 0.735, 0], random = Math.random;   // flies right, at y 108.8, at 1.1 px per tick
      Math.random = () => values.shift() ?? 0;
      window.__wbDebug!.spawnGimmick('plane', 260.2);
      Math.random = random;
    });
    // The delay: 96 ticks of menu time put the plane half a pixel past the ball of flight tick 17 (384, 108.8).
    const age = () => a.page.evaluate(() => window.__wbDebug!.gimmicks().find(g => g.type === 'plane')?.t);
    for (let step = 0; step < 120 && (await age())! < 96; step++) await Promise.all(pages.map(p => p.clock.runFor(16)));
    expect(await age()).toBe(96);
  }
  await a.page.click('#os-start');
  for (let step = 0; step < 20; step++) {
    if ((await Promise.all(pages.map(phase))).every(value => value === 'playing')) break;
    await advance();
  }
  expect(await Promise.all(pages.map(phase))).toEqual(['playing', 'playing']);
  // A real DOM event, observed before the next sampler, must alter a drawn player within the browser budget.
  const input = await a.page.evaluate(() => {
    const at = performance.now(), x = window.__wbDebug!.online.world().blobs[0]!.x;
    dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyD', bubbles: true }));
    return { at, x };
  });
  for (let step = 0; step < 12; step++) await advance();
  expect(await a.page.evaluate(() => window.__wbDebug!.online.world().blobs[0]!.x)).toBeGreaterThan(input.x);
  if (plane) expect(await a.page.evaluate(() => window.__wbDebug!.gimmicks().map(g => g.type)), 'the plane flies on in the match').toContain('plane');
  await a.page.evaluate(() => dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyD', bubbles: true })));
  for (let step = 0; step < 88; step++) await advance();
  const rendered = await a.page.evaluate(() => (window as FlightWindow).__flight.rendered);
  const peerStats = await Promise.all(pages.map(p => p.evaluate(() => window.__wbDebug!.online.netStats()!)));
  const stats = peerStats[0]!;
  const reaction = rendered.find(r => r.at >= input.at && r.blobX > input.x)!;
  expect(reaction).toBeDefined(); expect(reaction.at - input.at).toBeLessThanOrEqual((stats.delay + 2) * 1000 / 60);
  for (const peer of peerStats) {
    expect(peer.waitPhases).toBe(0); expect(peer.ticks).toBeGreaterThan(60); expect(peer.verifiedThrough).toBeGreaterThanOrEqual(59);
  }
  const checkpoints = await Promise.all(pages.map(p => p.evaluate(() => window.__wbDebug!.online.checksum(59))));
  for (const checkpoint of checkpoints) expect(checkpoint).not.toBeNull();
  expect(checkpoints[0]).toBe(checkpoints[1]);
  expect(rendered.some(r => r.predicted > 0)).toBe(true);
  // Compare actual canvas translations, by simulation frame, with unchanged free-flight physics in Node.
  const rng = seededRng(1), reference = newMatchState([['orange', 'white'], ['blue', 'white']], ['A', 'B']); restartMatch(reference, cfg, rng);
  reference.phase = 'play'; Object.assign(reference.ball, { x: 350, y: 100, vx: 2, vy: -2 });
  const trajectory = [{ x: reference.ball.x, y: reference.ball.y }];
  for (let n = 0; n < 35; n++) { stepMatch(reference, cfg, [IDLE, IDLE], rng); trajectory.push({ x: reference.ball.x, y: reference.ball.y }); }
  const free = rendered.filter(r => r.frame <= 35);
  expect(free.length).toBeGreaterThan(10);
  // Drawn positions blend the previous and the current tick (#575): each lies on the segment between them.
  let blended = 0;
  for (const r of free) {
    const prev = trajectory[Math.max(0, r.frame - 1)]!, cur = trajectory[r.frame]!;
    const t = cur.x === prev.x ? (cur.y === prev.y ? 0 : (r.y - prev.y) / (cur.y - prev.y)) : (r.x - prev.x) / (cur.x - prev.x);
    expect(t).toBeGreaterThanOrEqual(-1e-6); expect(t).toBeLessThanOrEqual(1 + 1e-6);
    expect(r.x).toBeCloseTo(prev.x + (cur.x - prev.x) * t, 6); expect(r.y).toBeCloseTo(prev.y + (cur.y - prev.y) * t, 6);
    if (t > 1e-6 && t < 1 - 1e-6) blended++;
  }
  expect(blended).toBeGreaterThan(0);   // a build without blending draws only exact tick positions and fails here
  console.log(`260 app input response ${reaction.at - input.at} ms, budget ${(stats.delay + 2) * 1000 / 60} ms, ${free.length} canvas flight samples, waits ${peerStats.map(peer => peer.waitPhases).join('/')}, checkpoint ${checkpoints[0]}`);
  expect([...a.errors, ...b.errors]).toEqual([]);
});

test('set break remains visible on both real peers through pause and delayed input', async ({ browser }) => {
  test.setTimeout(60_000);
  const a = await openApp(browser, 'Anna Set', 0), b = await openApp(browser, 'Ben Set', 3);
  await equipBallFixture(a.page, 'ball:earth'); await equipBallFixture(b.page, 'ball:swirl');
  for (const p of [a.page, b.page]) await p.evaluate(() => {
    window.__wbDebug!.online.setFixture('set-break');
    window.__wbDebug!.online.setProfile({ delayMs: 40, stallMs: 60, every: 12 });
    const descriptionId = document.getElementById('c')!.getAttribute('aria-describedby')!.split(/\s+/).find(id => id.startsWith('match-status-'))!;
    const live = document.getElementById(descriptionId)!.nextElementSibling!;
    if (live.getAttribute('role') !== 'status') throw new Error('Match status live region missing');
    const announcements: string[] = [];
    Object.assign(window, { __setAnnouncements: announcements });
    // Observe before the handshake starts the match, so an early or repeated announcement is caught.
    new MutationObserver(records => {
      for (const _ of records) announcements.push(live.textContent ?? '');
    }).observe(live, { childList: true, subtree: true, characterData: true });
  });
  const semantic = async (page: Page) => page.evaluate(() => {
    const descriptionId = document.getElementById('c')!.getAttribute('aria-describedby')!.split(/\s+/).find(id => id.startsWith('match-status-'))!;
    const description = document.getElementById(descriptionId)!;
    const live = description.nextElementSibling!;
    return { description: description.textContent, live: live.textContent, announcements: (window as unknown as { __setAnnouncements: string[] }).__setAnnouncements };
  });
  const announcement = 'Spieler 1, Anna Set, gewinnt Satz 1, 10:0.';
  const assertHistory = async (page: Page) => {
    const status = await semantic(page);
    await expectServingBall(page);
    expect(status.description).toContain('Best of 3.');
    expect(status.description).toContain('Sätze: Spieler 1, Anna Set, 1; Spieler 2, Ben Set, 0.');
    expect(status.description).toContain('Satz 1: Spieler 1, Anna Set, 10:0.');
    expect(status.description).toContain('2 Sätze offen.');
    expect(status.live).toBe(announcement);
    // The fixture rigs 9:0 before the first tick, and the host shows that for the frames it waits for the guest (#2925); a real match starts at 0:0.
    expect(status.announcements.filter(text => !text.includes('Stand 9:0.'))).toEqual([announcement]);
  };
  await pair(a, b, turboBo3); await a.page.click('#os-start');
  for (const p of [a.page, b.page]) {
    await expect.poll(() => p.evaluate(() => window.__wbDebug!.setBreak().text)).toBe('ANNA SET\nGEWINNT SATZ 1');
    await assertHistory(p);
  }
  await a.page.keyboard.press('Escape');
  await expect.poll(() => phase(a.page)).toBe('paused-local');
  await expect.poll(() => phase(b.page)).toBe('paused-remote');
  const held = await Promise.all([a.page, b.page].map(p => p.evaluate(() => window.__wbDebug!.setBreak())));
  // A real pause longer than the whole old Turbo break must not consume its remaining ticks.
  await b.page.waitForTimeout(2500);   // real wait: the held state is compared after the old break would have run out
  expect(await Promise.all([a.page, b.page].map(p => p.evaluate(() => window.__wbDebug!.setBreak())))).toEqual(held);
  for (const p of [a.page, b.page]) await assertHistory(p);
  await a.page.click('#p-resume');
  for (const p of [a.page, b.page]) {
    await expect.poll(() => phase(p)).toBe('playing');
    // 3, 2, 1 (#2966) stands in for the announcement, which then returns.
    await expect.poll(() => p.evaluate(() => window.__wbDebug!.setBreak().text)).toBe('ANNA SET\nGEWINNT SATZ 1');
    await assertHistory(p);
  }
  for (const p of [a.page, b.page]) await expect.poll(() => p.evaluate(() => window.__wbDebug!.setBreak().text), { timeout: 15_000 }).toBeNull();
  for (const p of [a.page, b.page]) {
    expect((await p.evaluate(() => window.__wbDebug!.setBreak())).sets).toEqual([1, 0]);
    await assertHistory(p); // The next-set transition preserves confirmed history without replaying it.
    expect((await p.evaluate(() => window.__wbDebug!.online.netStats()))!.maxProvisionalTicks).toBeLessThanOrEqual(8);
    await expect.poll(() => p.evaluate(() => window.__wbDebug!.online.checksum(359))).not.toBeNull();
  }
  expect(await a.page.evaluate(() => window.__wbDebug!.online.checksum(359))).toBe(await b.page.evaluate(() => window.__wbDebug!.online.checksum(359)));
  expect([...a.errors, ...b.errors]).toEqual([]);
});

/** The dark modules of the room QR code, read back from its SVG path as rows of 0 and 1 (quiet zone cut off). */
const drawnQr = (page: Page) => page.locator('#os-qr svg').evaluate(svg => {
  const n = Number(svg.getAttribute('viewBox')!.split(' ')[2]), size = n - 8;
  const rows = Array.from({ length: size }, () => new Array<string>(size).fill('0'));
  for (const m of svg.querySelector('path')!.getAttribute('d')!.matchAll(/M(\d+) (\d+)h(\d+)v1h-\3z/g)) {
    for (let i = 0; i < Number(m[3]); i++) rows[Number(m[2]) - 4][Number(m[1]) - 4 + i] = '1';
  }
  return rows.map(r => r.join(''));
});

// #2586: AC-1, AC-2, AC-4, AC-7 on the built app.
test('a host waiting in a code room shows the QR code of exactly the room link, and nothing leaves the page host for it', async ({ browser }) => {
  const host = await openApp(browser, 'QR Host', 0);
  const hosts = new Set<string>();
  // The number of running matches (#2895) comes from the game's own server, which has another address only in this harness.
  host.page.on('request', request => { const url = new URL(request.url()); if (/^https?:/.test(url.protocol) && url.pathname !== '/watch/matches') hosts.add(url.hostname); });
  await openLobby(host.page);
  await host.page.click('#ol-create');
  await expect(host.page.locator('#os-code')).toHaveText(/^[A-HJ-NP-Z2-9]{4}$/);
  const code = (await host.page.locator('#os-code').textContent())!;
  // #3249: the QR code opens from its button; there is no link field.
  await expect(host.page.locator('#os-qr svg')).toHaveCount(0);
  await host.page.click('#os-qr-open');
  await expect(host.page.locator('#os-qr svg[role="img"]')).toBeVisible();
  const link = (await host.page.locator('#os-qr').getAttribute('data-qr-link'))!;
  expect(new URL(link).searchParams.get('room')).toBe(code);
  await expect(host.page.locator('#os-qr')).toHaveAttribute('data-qr-link', link);
  await expect(host.page.locator('#os-qr svg')).toHaveAttribute('aria-label', /QR-Code/);
  // The drawn modules are the encoding of the room link, byte for byte (a phone scan itself is not tested here).
  expect(await drawnQr(host.page)).toEqual(encodeQr(link).rows.map(r => r.map(d => (d ? '1' : '0')).join('')));
  expect([...hosts]).toEqual([new URL(host.page.url()).hostname]);
  expect(host.errors).toEqual([]);
});

// #2980: the code of online matches loads after the menu. Without it an attempt says so, and the next one fetches it again and plays.
test('an attempt whose online code failed to load says so, and the next one connects', async ({ browser }) => {
  const code = /\/assets\/online-(match-code|connection)-[\w-]{8}\.js$/;
  const host = await openApp(browser, 'Anna', 0, {}, 'dist', async page => { await page.route(code, route => route.fulfill({ status: 404, contentType: 'text/html', body: '' })); });
  const guest = await openApp(browser, 'Ben', 3);
  await quickMatch(host.page);
  await expect(host.page.locator('#os-title')).toHaveText('Verbindung fehlgeschlagen');
  await expect(host.page.locator('#os-retry')).toBeVisible();
  await host.page.unroute(code);
  await host.page.click('#os-back');
  await pair(host, guest, async () => {});
  await host.page.click('#os-start');
  await inPlay(host.page);
  expect(guest.errors).toEqual([]);
});

test('a quick match search shows no QR code', async ({ browser }) => {
  const { page } = await openApp(browser, 'QR Quick', 0);
  await openPlay(page);
  await clickTile(page, '#oc-quick');
  await expect(page.locator('#os-title')).toBeVisible();
  await expect(page.locator('#os-qr')).toBeHidden();
  await expect(page.locator('#os-qr svg')).toHaveCount(0);
});

test('URL navigation keeps code rooms through kickoff and pause, then clears them on confirmed departure', async ({ browser }) => {
  test.setTimeout(120_000);
  const a = await openApp(browser, 'Route Host', 0), b = await openApp(browser, 'Route Guest', 3);
  const code = await pair(a, b, async () => {});
  for (const p of [a.page, b.page]) expect(new URL(p.url()).searchParams.get('room')).toBe(code);
  await a.page.click('#os-start');
  for (const p of [a.page, b.page]) {
    await expect.poll(() => phase(p), { timeout: 30_000 }).toBe('playing');
    await expect(p).toHaveURL(/#\/match\/online$/);
    expect(new URL(p.url()).searchParams.get('room')).toBe(code);
  }
  await a.page.goBack();
  await expect(a.page.locator('#navigation-leave')).toBeVisible();
  await a.page.click('#navigation-stay');
  await expect(a.page).toHaveURL(/#\/match\/online\/pause$/);
  await expect.poll(() => phase(a.page)).toBe('paused-local');
  await a.page.click('#p-settings');
  await a.page.goBack();
  await shown(a.page, '#m-pause');
  await expect(a.page.locator('#navigation-leave')).not.toBeVisible();
  await a.page.evaluate(() => { location.hash = '/credits'; });
  await expect(a.page.locator('#navigation-leave')).toBeVisible();
  await a.page.click('#navigation-confirm-leave');
  await shown(a.page, '#m-credits');
  expect(new URL(a.page.url()).searchParams.has('room')).toBe(false);
  await expect.poll(() => phase(b.page), { timeout: 30_000 }).toBe('ended');
  expect([...a.errors, ...b.errors]).toEqual([]);
});

test('URL navigation history offers an inactive code without joining; deliberate Join retains invite credit', async ({ browser }) => {
  test.setTimeout(120_000);
  const a = await openApp(browser, 'Invite Host', 0), b = await openApp(browser, 'History Guest', 3);
  await openLobby(a.page); await a.page.click('#ol-create');
  await expect(a.page.locator('#os-code')).toHaveText(/^[A-HJ-NP-Z2-9]{4}$/);
  const code = (await a.page.locator('#os-code').textContent())!;
  await b.page.evaluate(code => {
    const u = new URL(location.href); u.searchParams.set('room', code); u.hash = '/play/online';
    history.pushState(history.state, '', u);
    dispatchEvent(new PopStateEvent('popstate', { state: history.state }));
  }, code);
  await shown(b.page, '#m-online');
  await expect(b.page.locator('#ol-code')).toHaveValue(code);
  await expect(b.page.locator('#ol-code'), 'the link opens "Enter code"').toBeVisible();
  await expect(b.page.locator('#ol-tab-join')).toHaveAttribute('aria-selected', 'true');
  await expect(a.page.locator('#os-title')).toHaveText('Warte auf Gegner');
  await b.page.click('#ol-join');
  // WebRTC handshake between two fresh contexts; the default 5 s runs out under load.
  for (const p of [a.page, b.page]) await expect(p.locator('#os-title')).toHaveText('Match gefunden', { timeout: 20_000 });
  await expect.poll(() => a.page.evaluate(() => {
    const id = JSON.parse(localStorage.getItem('bv.identities')!)[0].id;
    return JSON.parse(localStorage.getItem(`bv.stats.${id}`) ?? '{}').linkJoins?.length ?? 0;
  })).toBe(1);
  await b.page.click('#os-back');
  await shown(b.page, '#m-online');
  expect(new URL(b.page.url()).searchParams.has('room')).toBe(false);
  expect([...a.errors, ...b.errors]).toEqual([]);
});

// Inspect the actual scene builder, including rollback presentation, on both built apps.
test('273 serving equipment agrees on both apps through points, reconnect and rematch', async ({ browser }) => {
  test.setTimeout(180_000);
  const a = await openApp(browser, 'Ball Host', 0), b = await openApp(browser, 'Ball Guest', 3);
  for (const [side, ball] of [[a, 'ball:earth'], [b, 'ball:swirl']] as const) {
    await equipBallFixture(side.page, ball);
    await side.page.evaluate(() => {
      window.__wbDebug!.online.setProfile({ delayMs: 30, stallMs: 60, every: 12 });
      const samples: ReturnType<import('../../src/app/debug-hook').OnlineDebugApi['world']>[] = [];
      Object.assign(window, { __ballSamples: samples });
      setInterval(() => {
        const api = window.__wbDebug!.online;
        if (api.phase === 'playing' || api.phase === 'ended') samples.push(api.world());
      }, 20);
    });
  }
  await pair(a, b, async page => {
    await page.locator('#ol-rules button', { hasText: 'Eigener Modus' }).click();
    await pickSetupInput(page.locator('#olcu-points'), /^bis 5$/);
    await page.locator('#ol-custom .row', { hasText: 'Vorsprung' }).locator('.strip-opt', { hasText: 'Egal' }).click();
  });
  await a.page.click('#os-start');
  for (const p of [a.page, b.page]) { await expect.poll(() => phase(p)).toBe('playing'); await expectServingBall(p); }
  await a.page.evaluate(() => window.__wbDebug!.online.dropLink());
  await expect.poll(() => phase(a.page)).toBe('reconnecting');
  for (const p of [a.page, b.page]) await expect.poll(() => phase(p), { timeout: 20_000 }).toBe('playing');
  for (const p of [a.page, b.page]) { await p.keyboard.down('d'); await p.keyboard.down('ArrowRight'); }
  // 529: live phases render the current server's ball; point, set break and over keep the ball of the rally
  // that just ended, although the award already flipped `server`. Keyed by score, the held ball must match on both apps.
  const HELD = new Set(['point', 'setend', 'over', 'paused']);
  const heldByScore: Map<string, string | null>[] = [];
  // Both checks run while the rally is live: after the end the ball holds the final rally's server (529).
  for (const p of [a.page, b.page]) await expectServingBall(p);
  for (const p of [a.page, b.page]) {
    await expect(p.locator('#online-end')).toBeVisible({ timeout: 120_000 });
    const samples = await p.evaluate(() => (window as unknown as { __ballSamples: { server: number; renderedBall: string | null; ballBySide: string[]; phase: string; score: number[] }[] }).__ballSamples);
    expect(new Set(samples.map(s => s.server))).toEqual(new Set([0, 1]));
    expect(samples.some(s => s.phase === 'point')).toBe(true);
    const held = new Map<string, string | null>();
    let rallyServer: number | undefined;
    for (const s of samples) {
      expect(s.ballBySide).toEqual(['ball:earth', 'ball:swirl']);
      if (!HELD.has(s.phase)) rallyServer = s.server;
      const shown = HELD.has(s.phase) ? rallyServer ?? s.server : s.server;
      expect(s.renderedBall).toBe(shown === 0 ? 'ball:earth' : 'ball:swirl');
      if (HELD.has(s.phase)) held.set(s.score.join(':'), s.renderedBall);
    }
    expect(samples.some(s => s.phase === 'point' && s.renderedBall !== (s.server === 0 ? 'ball:earth' : 'ball:swirl'))).toBe(true);
    heldByScore.push(held);
  }
  // One set, so a score names one rally end; a mispredicted score on one app cannot recur in the true sequence.
  const shared = [...heldByScore[0].keys()].filter(k => heldByScore[1].has(k));
  expect(shared.length).toBeGreaterThan(0);
  for (const k of shared) expect(heldByScore[1].get(k), `held ball at ${k}`).toBe(heldByScore[0].get(k));
  // The bounded checkpoint map evicts the first second during a complete match.
  const verified = await Promise.all([a.page, b.page].map(p => p.evaluate(() => window.__wbDebug!.online.netStats()!.verifiedThrough)));
  const checkpoint = Math.floor((Math.min(...verified) + 1) / 30) * 30 - 1;
  expect(checkpoint).toBeGreaterThanOrEqual(0);
  const sums = await Promise.all([a.page, b.page].map(p => p.evaluate(tick => window.__wbDebug!.online.checksum(tick), checkpoint)));
  for (const sum of sums) expect(sum).not.toBeNull();
  expect(sums[0]).toBe(sums[1]);
  for (const p of [a.page, b.page]) { await p.keyboard.up('d'); await p.keyboard.up('ArrowRight'); }
  await a.page.click('#oe-rematch'); await b.page.click('#oe-rematch');
  for (const p of [a.page, b.page]) { await expect.poll(() => phase(p)).toBe('playing'); await expectServingBall(p); }
  expect([...a.errors, ...b.errors]).toEqual([]);
});
