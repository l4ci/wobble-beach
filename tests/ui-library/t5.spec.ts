import { openCase } from './open-case';
import { expect, test, type FrameLocator, type Page } from '../support/test';
import { openVerifiedFrame } from './verified-frame';
import { DAYTIME_IDS, FACE_KINDS, HOLIDAY_IDS } from './t5-contract';
import { loadCaseCatalog } from '../../tools/ui-library/case-declarations';

const preview = (page: Page) => page.frameLocator('iframe[title="Production UI preview"]');
/** Pristine previews hold the whole atom case in one frame, so interaction specs find every specimen. */
const pristine = '&verify=off&view=whole';
const event = (page: Page, text: string | RegExp) => expect(page.locator('#events li', { hasText: text }).first()).toBeVisible();
/** Stable fingerprint of a frame canvas: 32-bit FNV over its pixels. */
const fingerprint = (frame: FrameLocator, selector: string) => frame.locator(selector).evaluate((canvas: HTMLCanvasElement) => {
  const data = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
  let hash = 2166136261, ink = 0;
  for (let i = 0; i < data.length; i += 4) { hash = Math.imul(hash ^ (data[i] | data[i + 1] << 8 | data[i + 2] << 16 | data[i + 3] << 24), 16777619) >>> 0; if (data[i + 3]) ink++; }
  return { hash, ink };
});

test('pause: untrusted colors resolve through the palette at the sink (#1864)', async ({ page }) => {
  await openVerifiedFrame(page, 'pause-overview', 'untrusted-color');
  const names = page.locator('#p-overview .pause-participant strong');
  await expect(names).toHaveText(['Ada', 'Bo']);
  await expect(names.nth(0)).toHaveAttribute('style', '--participant-color:#ff7a1a');
  await expect(names.nth(1)).toHaveAttribute('style', '--participant-color:#2f8cff');
  expect(await names.nth(0).evaluate(el => (el as HTMLElement).style.display)).toBe('');
});

test('pause: resume and settings emit their ports; leaving an offline match does not tell the other side', async ({ page }) => {
  let frame = await openCase(page, 'pause-actions', { query: pristine });
  await frame.locator('#p-resume').click();
  await event(page, 'match.resume');
  await frame.locator('#p-settings').click();
  await event(page, 'settings.open');
  await frame.locator('#p-stats').click();
  await event(page, 'own.show');
  await frame.locator('#p-main').click();
  await expect(page.locator('#events li', { hasText: 'match.giveUp' })).toHaveCount(0);   // a bot match asks once (#2734)
  await frame.locator('#p-sure [data-om-yes]').click();
  await event(page, 'match.giveUp');   // a local match is given up, not left (#2410)
  await expect(page.locator('#events li', { hasText: 'match.toMainMenu' })).toHaveCount(0);
  await expect(page.locator('#events li', { hasText: 'online.leave' })).toHaveCount(0);
  frame = await openCase(page, 'pause-overview', { query: pristine });
  await expect(frame.locator('#p-overview .pause-participant')).toHaveCount(2);
});

test('board hosts: the overlay board shares the card panel, places its X at the corner and keeps a title text (#1204)', async ({ page }) => {
  const frame = await openCase(page, 'board-hosts', { query: pristine });
  const narrow = frame.locator('[data-board="narrow"] .board');
  await expect(narrow).toBeVisible();
  // One rule set for both hosts: the board paints like a menu card panel (.cardwrap) in the same frame.
  const [board, card] = await narrow.evaluate(el => {
    const paint = (e: Element) => { const c = getComputedStyle(e); return [c.backgroundImage, c.borderTopWidth, c.borderTopColor, c.borderTopLeftRadius, c.boxShadow, c.paddingTop].join(' | '); };
    // Atoms sit on the white sheet (tools/ui-library/sheet.ts), which flattens .cardwrap: measure the reference card without it.
    const doc = el.ownerDocument, sheet = doc.getElementById('ui-library-sheet') as HTMLStyleElement | null;
    const ref = doc.createElement('div'); ref.className = 'cardwrap'; doc.body.append(ref);
    if (sheet) sheet.media = 'not all';
    const both = [paint(el), paint(ref)];
    if (sheet) sheet.media = ''; ref.remove(); return both;
  });
  expect(board).toBe(card);
  expect(await narrow.evaluate(el => (el as HTMLElement).offsetWidth)).toBe(520);   // layout width; the open animation may still scale the box
  // The X overhangs the top right corner, as on a card; the footer sits below the body.
  const [box, x, body, foot] = await Promise.all(['', ' > .pclose', ' > .board-body', ' > .board-foot'].map(s => frame.locator(`[data-board="narrow"] .board${s}`).boundingBox()));
  expect(x!.y).toBeLessThan(box!.y);
  expect(x!.x + x!.width).toBeGreaterThan(box!.x + box!.width);
  expect(foot!.y).toBeGreaterThanOrEqual(body!.y + body!.height - 1);
  await expect(frame.locator('[data-board="default"] .pclose')).toHaveCount(0);
  await expect(frame.locator('[data-board="wide"] .board-foot')).toHaveCount(0);
  await expect(frame.locator('[data-board="title-text"] .ptitle > h1')).toHaveText('Lena gewinnt!');
});

test('pause: the board X resumes like Escape and leaves nothing (#1204)', async ({ page }) => {
  const frame = await openCase(page, 'pause-actions', { query: pristine });
  await frame.locator('#p-close').click();
  await event(page, 'match.resume');
  await expect(page.locator('#events li', { hasText: 'match.toMainMenu' })).toHaveCount(0);
});

// #2412: online, Give up emits giveUp (the end screen opens by the match phase, the link stays); only over the result the button leaves.
test('pause: giving up an online match ends it for both and does not leave the link', async ({ page }) => {
  const frame = await openCase(page, 'pause-online', { query: pristine });
  await frame.locator('#p-main').click();
  await event(page, 'online.giveUp');
  await expect(page.locator('#events li', { hasText: 'online.leave' })).toHaveCount(0);
  await expect(page.locator('#events li', { hasText: 'match.toMainMenu' })).toHaveCount(0);
});

test('tournament: start is disabled by an input conflict; abort and start emit their ports', async ({ page }) => {
  let frame = await openCase(page, 'tournament-conflict', { query: pristine });
  await expect(frame.locator('#t-go')).toBeDisabled();
  await expect(frame.locator('#t-input-conflict')).not.toHaveText('');
  frame = await openCase(page, 'tournament-running', { query: pristine });
  await expect(frame.locator('#t-go')).toBeEnabled();
  await expect(frame.locator('.match.next')).toHaveCount(1);
  await frame.locator('#t-go').click();
  await event(page, 'match.newGame');
  // #1204 T7: Abbrechen in a running tournament asks first; Zurück closes the question and the tournament goes on.
  frame = await openCase(page, 'tournament-running', { query: pristine });
  await frame.locator('#t-abort').click();
  await expect(frame.locator('#t-abort-text')).toBeVisible();
  await expect(frame.locator('#t-abort-go')).toBeDisabled();
  await expect(frame.locator('#t-go')).toBeHidden();
  await expect(frame.locator('#t-abort-cancel')).toBeFocused();
  await frame.locator('#t-abort-cancel').click();
  await expect(frame.locator('#t-abort-box')).toBeHidden();
  await expect(frame.locator('#t-go')).toBeEnabled();
  await expect(frame.locator('#t-abort')).toBeFocused();
  await expect(page.locator('#events li', { hasText: 'tournament.leave' })).toHaveCount(0);
  // A finished tournament has nothing to lose: Hauptmenü leaves at once.
  frame = await openCase(page, 'tournament-finished', { query: pristine });
  await frame.locator('#t-abort').click();
  await event(page, 'tournament.leave');
});

test('tournament: the board keeps the focus order of the overlay (Abbrechen, the device chips, Spiel starten)', async ({ page }) => {
  const frame = await openCase(page, 'tournament-running', { query: pristine });
  // AC-2 (#1204): the footer start comes first in the DOM, so Tab still meets Abbrechen first and Spiel starten last.
  const order = await frame.locator('#tour').evaluate(root => [...root.querySelectorAll<HTMLElement>('button, [tabindex]')]
    .filter(el => !(el as HTMLButtonElement).disabled && el.tabIndex >= 0 && el.getClientRects().length > 0)
    .map(el => el.id || (el.closest('[id^="t-dev-"]')?.id ?? '?')));
  expect(order[0]).toBe('t-abort');
  expect(order.at(-1)).toBe('t-go');
  expect(order.slice(1, -1).length).toBeGreaterThan(0);
  expect(order.slice(1, -1).every(id => id === 't-dev-0' || id === 't-dev-1')).toBe(true);
});

test('tournament: a finished run offers a rematch that rebuilds the bracket', async ({ page }) => {
  const frame = await openCase(page, 'tournament-finished', { query: pristine });
  await expect(frame.locator('.podium .pod')).toHaveCount(3);
  await expect(frame.locator('#t-go')).toBeEnabled();
  await frame.locator('#t-go').click();
  await expect(frame.locator('.match.next')).toHaveCount(1);
  await expect(frame.locator('.podium')).toHaveCount(0);
});

test('tilt HUD: the permission prompt is hidden until needed and emits the request', async ({ page }) => {
  const frame = await openCase(page, 'tilt-hud', { query: pristine });
  await expect(frame.locator('#tiltperm')).toBeVisible();
  await frame.locator('#tiltperm').click();
  await event(page, 'tilt.request');
  await openCase(page, 'tilt-hud');
  for (const state of ['hidden', 'granted-hidden']) await expect(page.locator(`#expectations li[data-state="${state}"]`)).toHaveAttribute('data-status', 'pass');
});

test('game over: each button emits its port and the awards show a streak card', async ({ page }) => {
  let frame = await openCase(page, 'game-over-buttons', { query: pristine });
  await frame.locator('#go-new').click();
  await event(page, 'round.new');
  await frame.locator('#go-exit').click();
  await event(page, 'match.exitToMenu');
  frame = await openCase(page, 'game-over-awards', { query: pristine });
  await expect(frame.locator('.award')).toHaveCount(2);
  await expect(frame.locator('.award .streak').first()).toBeVisible();
});

test('navigation leave: stay and leave resolve the pending decision', async ({ page }) => {
  let frame = await openCase(page, 'navigation-leave', { query: pristine });
  await frame.locator('#navigation-stay').click();
  await event(page, 'navigation.answer: false');
  frame = await openCase(page, 'navigation-leave', { query: pristine });
  await frame.locator('#navigation-confirm-leave').click();
  await event(page, 'navigation.answer: true');
});

test('navigation leave: a tap outside the dialog stays (closedby any)', async ({ page }) => {
  const frame = await openCase(page, 'navigation-leave', { query: pristine });
  const box = (await frame.locator('#navigation-leave').boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y - 12);
  await event(page, 'navigation.answer: false');
  await expect(frame.locator('#navigation-leave')).not.toBeVisible();
});

test('menu button: one real button switches its glyph with the in-match and close classes', async ({ page }) => {
  const frame = await openCase(page, 'menu-button', { query: '&view=whole' });
  await expect(page.locator('#expectations li[data-state="close"]')).toHaveAttribute('data-status', 'pass');
  await expect(frame.locator('#menubtn')).toHaveCount(1);
});

test('online AFK: the live region holds words only; the ticking count is silent', async ({ page }) => {
  const frame = await openCase(page, 'online-afk-warning', { query: pristine });
  await expect(frame.locator('#op-afk-text')).toHaveAttribute('role', 'status');
  await expect(frame.locator('#op-afk-count')).toHaveAttribute('aria-hidden', 'true');
});

test('canvas: every daytime, season and face is a distinct real render', async ({ page }) => {
  for (const [id, attr, ids] of [['canvas-daytimes', 'data-daytime', DAYTIME_IDS], ['canvas-seasons', 'data-season', HOLIDAY_IDS], ['canvas-faces', 'data-face', FACE_KINDS]] as const) {
    const frame = await openCase(page, id, { query: pristine });
    const prints = new Map<string, number>();
    for (const member of ids) {
      const { hash, ink } = await fingerprint(frame, `canvas[${attr}="${member}"]`);
      expect(ink, `${id}/${member} painted`).toBeGreaterThan(0);
      prints.set(member, hash);
    }
    expect(new Set(prints.values()).size, `${id} members render differently: ${JSON.stringify([...prints])}`).toBe(ids.length);
  }
});

test('canvas: the live HUD states paint distinct frames', async ({ page }) => {
  const frame = await openCase(page, 'canvas-hud-live');
  const members = (await loadCaseCatalog()).caseDecls.find(c => c.id === 'canvas-hud-live')!.states;
  const prints = new Set<number>();
  for (const member of members) {
    await expect(page.locator(`#expectations li[data-state="${member}"]`)).toHaveAttribute('data-status', 'pass');
    prints.add((await fingerprint(frame, `canvas[data-hud="${member}"]`)).hash);
  }
  expect(prints.size).toBe(members.length);
});

// Declaration/manifest parity is checked by tests/unit/ui-library/case-declarations.test.ts.
test('the catalog leaves no unmapped candidate once the chrome cases are mapped', async ({ page }) => {
  await openCase(page, 'pause-overview');
  await page.locator('#coverage-panel > summary').click();
  await page.locator('#gaps > summary').click();
  await expect(page.locator('#coverage-gaps li').first()).toBeVisible();
  await expect(page.locator('#coverage-gaps li[data-kind="unmapped-candidate"]')).toHaveCount(0);
});

test('gold sheet pairs every surface with Yellow at phone and desktop scale', async ({ page }) => {
  const frame = await openCase(page, 'canvas-gold');
  const surfaces = ['Gold', 'Gelb', 'Gold-purist', 'Gelb-purist', ...['tongue', 'fangs', 'whistle', 'sunglasses', 'buttoneyes', 'sleepyeyes'].flatMap(face => [`Gold-face-${face}`, `Gelb-face-${face}`]), ...['headband', 'cap', 'wizard', 'crown'].flatMap(part => [`${part}:gold`, part === 'crown' ? part : `${part}:gelb`])];
  for (const surface of surfaces) for (const suffix of ['', '-small']) {
    const state = `${surface}${suffix}`;
    await expect(page.locator(`#expectations li[data-state="${state}"]`)).toHaveAttribute('data-status', 'pass');
    await expect(frame.locator(`canvas[data-gold="${state}"]`)).toHaveAttribute('width', suffix ? '72' : '144');
    expect((await fingerprint(frame, `canvas[data-gold="${state}"]`)).ink, state).toBeGreaterThan(300);
  }
  for (const suffix of ['', '-small']) {
    const pixels = await frame.locator(`canvas[data-gold="Gold${suffix}"]`).evaluate((canvas: HTMLCanvasElement) => {
      const data = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
      let shadow = 0, specular = 0;
      for (let i = 0; i < data.length; i += 4) if (data[i + 3] === 255) {
        if (data[i] <= 198 && data[i + 1] <= 145 && data[i + 2] <= 40) shadow++;
        if (data[i] >= 248 && data[i + 1] >= 248 && data[i + 2] >= 220) specular++;
      }
      return { shadow, specular };
    });
    expect(pixels.shadow, `gold core ${suffix}`).toBeGreaterThan(10);
    expect(pixels.specular, `specular streak ${suffix}`).toBeGreaterThan(0);
    expect(await fingerprint(frame, `canvas[data-gold="Gold${suffix}"]`)).not.toEqual(await fingerprint(frame, `canvas[data-gold="Gelb${suffix}"]`));
  }
});

test('beach sheet verifies still finds and every hermit, clam and starfish state using production renderers', async ({ page }) => {
  await openCase(page, 'canvas-beach');
  for (const state of ['urchin', 'sand-dollar', 'hermit-walking', 'hermit-retracting', 'hermit-hidden', 'hermit-peeking', 'hermit-resumed', 'shells', 'clam-closed', 'clam-opening', 'clam-open', 'clam-pearl', 'clam-closing', 'starfish-resting', 'starfish-turning', 'starfish-settled', 'gimmicks-off']) {
    await expect(page.locator(`#expectations li[data-state="${state}"]`)).toHaveAttribute('data-status', 'pass');
  }
  const frame = preview(page), prints = new Set<number>();
  for (const state of ['urchin', 'sand-dollar', 'hermit-walking', 'hermit-retracting', 'hermit-hidden', 'hermit-peeking', 'hermit-resumed', 'shells', 'clam-closed', 'clam-opening', 'clam-open', 'clam-pearl', 'clam-closing', 'starfish-resting', 'starfish-turning', 'starfish-settled', 'gimmicks-off']) {
    prints.add((await fingerprint(frame, `canvas[data-beach="${state}"]`)).hash);
  }
  expect(prints.size).toBe(17);
  await page.screenshot({ path: test.info().outputPath('beach-sheet.png'), fullPage: true });
  await expect(page.locator('#diagnostics')).toHaveText('');
});

// #1578: the game over footer buttons are standard board buttons. The board sits outside #menu, so a missing font
// scope or an extra size class shows up only here; the pause footer is the reference (secondary danger + primary).
// One state per verified frame (openVerifiedFrame): the state's act has run and its expectations passed before the
// read. Layout height (`offsetHeight`), not the bounding box: the pause panel's open transform scales the box while it settles.
async function buttonBoxes(page: Page, id: string, state: string, selectors: readonly string[]) {
  await openVerifiedFrame(page, id, state);
  return Promise.all(selectors.map(async selector => {
    const button = page.locator(selector);
    await expect(button).toBeVisible();
    return button.evaluate((el: HTMLElement) => {
      const s = getComputedStyle(el);
      return { fontFamily: s.fontFamily, fontSize: s.fontSize, fontWeight: s.fontWeight, lineHeight: s.lineHeight, minHeight: s.minHeight, padding: s.padding, height: el.offsetHeight };
    });
  }));
}
test('game over: Exit and the primary button match the online end footer buttons in font, size and padding', async ({ page }) => {
  const [secondary, primary] = await buttonBoxes(page, 'online-end', 'rematch-available', ['#oe-leave', '#oe-rematch']);
  // The side action is a round icon button (#3253): as high as the main button, its words the name only.
  expect([primary.height, secondary.height, secondary.fontSize]).toEqual([48, 48, '0px']);
  for (const [mode, ids] of [['bot', ['#go-exit', '#go-new']], ['2p', ['#go-exit', '#go-new']], ['tournament', ['#go-plan']]] as const) {
    const boxes = await buttonBoxes(page, 'game-over-buttons', mode, ids);
    ids.forEach((id, i) => expect(boxes[i], `${mode} ${id}`).toEqual(id === '#go-exit' ? secondary : primary));
    if (mode === 'tournament') continue;
    const exit = page.getByRole('button', { name: 'Verlassen', exact: true });
    await expect(exit).toHaveAttribute('id', 'go-exit');
    await expect(exit).toHaveAttribute('title', 'Verlassen');
    expect(await exit.evaluate((el: HTMLElement) => el.offsetWidth), mode).toBe(48);
  }
});
