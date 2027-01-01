import { expect, test } from '../support/test';
import { daGame } from '../../src/i18n/lang/da/game';
import { deGame } from '../../src/i18n/lang/de/game';
import { enGame } from '../../src/i18n/lang/en/game';
import { esGame } from '../../src/i18n/lang/es/game';
import { frGame } from '../../src/i18n/lang/fr/game';
import { itGame } from '../../src/i18n/lang/it/game';
import { plGame } from '../../src/i18n/lang/pl/game';
import { trGame } from '../../src/i18n/lang/tr/game';
import { deScreens } from '../../src/i18n/lang/de/screens';
import { PRESETS } from './presets';
import { openScenario, buildUrl } from './scenario-page';
import { SCENARIOS, finishAnimations } from './scenarios';

// #1456: on a phone the rating row of the ranked end screen sat on the painted stats lines. Since #1624 (#1204 T11) the end is a
// board over the dimmed court that repeats the set score and both stats lines itself. Every row state, every language, three phone
// widths, each page opened at its width (no resize after boot): the row covers none of the board's lines (score, stats, note,
// reward card) and no visible button, and keeps a side margin inside the page.
const STATES = {
  pending: { kind: 'pending' },
  gain: { kind: 'rated', before: 1012, after: 1030, provisional: false },
  loss: { kind: 'rated', before: 1030, after: 1012, provisional: false },
  first: { kind: 'rated', before: null, after: 1000, provisional: true },
  provisional: { kind: 'rated', before: 1000, after: 1018, provisional: true },
  'no-change': { kind: 'unrated' },
  unknown: { kind: 'unknown' },
} as const;
const WIDTHS = [[320, 568], [375, 667], [393, 727]] as const;
const GAME = { de: deGame, en: enGame, es: esGame, fr: frGame, it: itGame, da: daGame, pl: plGame, tr: trGame } as const;
/** The text a stats line starts with: the message up to its first placeholder. */
const lead = (msg: string) => msg.slice(0, msg.indexOf('{')).trimEnd();
/** Side margin the row keeps inside the page. */
const GUTTER = 8;

type Box = { top: number; bottom: number; left: number; right: number };
const overlaps = (a: Box, b: Box) => a.top < b.bottom && b.top < a.bottom && a.left < b.right && b.left < a.right;

for (const [lang, game] of Object.entries(GAME)) for (const [width, height] of WIDTHS) {
  test(`ranked end (${lang}): the rating row clears the stats lines and the buttons at ${width} px @mobile`, async ({ browser }, info) => {
    const scenario = SCENARIOS.find(s => s.name === 'online-end-ranked-mobile')!;
    const preset = { ...PRESETS[scenario.preset], 'bv.settings': JSON.stringify({ ...JSON.parse(PRESETS[scenario.preset]['bv.settings']), lang }) };
    const { context, page } = await openScenario(browser, info, scenario, buildUrl(scenario), { viewport: { width, height }, preset });
    const stats = [lead(game['hud.stats.longest']), lead(game['hud.stats.smashFault'])];
    try {
      for (const [name, rating] of Object.entries(STATES)) {
        await page.evaluate((r) => { window.__wbDebug!.session().online.rating = r as never; window.__tick(2); }, rating);
        await finishAnimations(page);
        const m = await page.evaluate(() => {
          const box = (el: Element) => { const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right }; };
          const shown = (el: HTMLElement) => el.checkVisibility({ visibilityProperty: true }) && el.getClientRects().length > 0;
          const row = document.querySelector<HTMLElement>('#oe-rating')!;
          const lines = [...document.querySelectorAll<HTMLElement>('#online-end :is(.go-score, .go-facts, #oe-note, .award)')].filter(shown)
            .map(el => ({ text: el.textContent ?? '', ...box(el) }));
          const score = document.querySelector('#online-end .go-score')!, facts = document.querySelector('#online-end .go-facts')!, foot = document.querySelector('#online-end .board-foot')!;
          return { lines, row: box(row), score: box(score), facts: box(facts), stats: [...facts.querySelectorAll('.go-stats > span')].map(el => el.textContent ?? ''), foot: box(foot), position: getComputedStyle(row).position, rowShown: !row.hidden, text: row.textContent, font: getComputedStyle(row).fontFamily,
            page: document.documentElement.clientWidth, inner: innerWidth, overflow: row.scrollWidth > row.clientWidth,
            buttons: [...document.querySelectorAll<HTMLElement>('button')].filter(shown).map(box) };
        });
        const at = `${lang} ${width} ${name} "${m.text}"`;
        console.log(`MEASURE ${info.project.name} ${at}: row ${m.row.left.toFixed(1)}..${m.row.right.toFixed(1)} x ${m.row.top.toFixed(1)}..${m.row.bottom.toFixed(1)}, page ${m.page}, inner ${m.inner}, font ${m.font}`);
        expect(m.rowShown, `${at}: row shown`).toBe(true);
        expect(m.page, `${at}: the page is as wide as the screen`).toBe(width);
        expect(m.stats.filter(l => stats.some(s => l.startsWith(s))), `${at}: the folded facts repeat both stats lines`).toHaveLength(2);
        expect(m.buttons.length, `${at}: Nochmal Ranked, Verlassen and the header buttons`).toBeGreaterThanOrEqual(3);
        // In-flow siblings never overlap, so the order is what can fail: the row is static, under the score, above the folded facts and the footer.
        expect(m.position, `${at}: a row in the board body`).toBe('static');
        expect(m.row.top, `${at}: under the score`).toBeGreaterThanOrEqual(m.score.bottom);
        expect(m.row.bottom, `${at}: above the match facts`).toBeLessThanOrEqual(m.facts.top);
        expect(m.row.bottom, `${at}: above the footer`).toBeLessThanOrEqual(m.foot.top);
        for (const line of m.lines) expect(overlaps(m.row, line), `${at}: row ${JSON.stringify(m.row)} covers "${line.text}" ${JSON.stringify(line)}`).toBe(false);
        for (const button of m.buttons) expect(overlaps(m.row, button), `${at}: row covers a button`).toBe(false);
        expect(m.row.left, `${at}: side margin`).toBeGreaterThanOrEqual(GUTTER);
        expect(m.row.right, `${at}: side margin`).toBeLessThanOrEqual(width - GUTTER);
        expect(m.overflow, `${at}: the text fits its box`).toBe(false);
      }
    } finally {
      await context.close();
    }
  });
}

// AC-3: desktop and landscape keep the row in the flow, above the awards (the #1424 layout; the board body since #1624).
for (const [width, height] of [[1280, 800], [844, 390], [640, 360]] as const) {
  test(`ranked end: the rating row stays in the board body above the awards at ${width}x${height} @desktop`, async ({ browser }, info) => {
    const scenario = SCENARIOS.find(s => s.name === 'online-end-ranked')!;
    const { context, page } = await openScenario(browser, info, scenario, buildUrl(scenario), { viewport: { width, height } });
    try {
      await page.evaluate(() => { window.__wbDebug!.session().online.rating = { kind: 'pending' } as never; window.__tick(2); });
      const at = await page.evaluate(() => {
        const row = document.querySelector<HTMLElement>('#oe-rating')!, next = row.nextElementSibling!;
        return { position: getComputedStyle(row).position, shown: !row.hidden, next: next.className };
      });
      expect(at).toEqual({ position: 'static', shown: true, next: 'awards' });
    } finally {
      await context.close();
    }
  });
  // #2326: Add friend for an account opponent follows the awards. With its longest line beside it the row stays inside the board
  // and the footer buttons stay visible. The scenario has no confirmed opponent, so the row is shown as the board writes it.
  test(`ranked end: the Add friend row follows the awards inside the board at ${width}x${height} @desktop`, async ({ browser }, info) => {
    const scenario = SCENARIOS.find(s => s.name === 'online-end-ranked')!;
    const { context, page } = await openScenario(browser, info, scenario, buildUrl(scenario), { viewport: { width, height } });
    try {
      await page.evaluate(({ add, note }) => {
        window.__wbDebug!.session().online.rating = { kind: 'pending' } as never;
        const row = document.querySelector<HTMLElement>('#oe-friend-row')!;
        row.hidden = false; row.querySelector('#oe-friend')!.textContent = add; row.querySelector('#oe-friend-note')!.textContent = note;
        window.__tick(2);
      }, { add: deScreens['screens.friends.add'], note: deScreens['screens.friends.refusal.their-friends-limit'] });
      const m = await page.evaluate(() => {
        const box = (el: Element) => { const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right }; };
        const row = document.querySelector<HTMLElement>('#oe-friend-row')!, board = row.closest('.board')!;
        const buttons = [...board.querySelectorAll<HTMLElement>('.board-foot button')].filter(b => b.offsetParent !== null);
        return {
          previous: row.previousElementSibling!.className, shown: getComputedStyle(row).display !== 'none',
          row: box(row), board: box(board), viewport: { width: innerWidth, height: innerHeight },
          buttons: buttons.map(b => ({ id: b.id, ...box(b), hit: b.contains(document.elementFromPoint((box(b).left + box(b).right) / 2, (box(b).top + box(b).bottom) / 2)) })),
        };
      });
      expect(m.previous, 'the row follows the awards').toBe('awards');
      expect(m.shown).toBe(true);
      expect(m.row.top, 'inside the board').toBeGreaterThanOrEqual(m.board.top);
      expect(m.row.bottom, 'inside the board').toBeLessThanOrEqual(m.board.bottom);
      expect(m.row.left).toBeGreaterThanOrEqual(m.board.left);
      expect(m.row.right).toBeLessThanOrEqual(m.board.right);
      expect(m.buttons.length, 'Nochmal Ranked and Verlassen').toBeGreaterThanOrEqual(2);
      for (const b of m.buttons) {
        expect(b.bottom, `${b.id} inside the screen`).toBeLessThanOrEqual(m.viewport.height);
        expect(b.top, `${b.id} under the row`).toBeGreaterThanOrEqual(m.row.bottom);
        expect(b.hit, `${b.id} can be tapped`).toBe(true);
      }
    } finally {
      await context.close();
    }
  });
}

// #2647: a notice on the online end board has its own row under the score, as on the local result board. The notice is put
// into the toast stack by hand (the board reads only the stack's height), in the longest shape a toast has: three lines.
for (const [width, height] of [[390, 664], [844, 390]] as const) for (const lang of ['de', 'fr'] as const) {
  test(`ranked end (${lang}): a notice covers no result line or button at ${width}x${height} @mobile`, async ({ browser }, info) => {
    const scenario = SCENARIOS.find(s => s.name === 'online-end-ranked-mobile')!;
    const preset = { ...PRESETS[scenario.preset], 'bv.settings': JSON.stringify({ ...JSON.parse(PRESETS[scenario.preset]['bv.settings']), lang }) };
    const { context, page } = await openScenario(browser, info, scenario, buildUrl(scenario), { viewport: { width, height }, preset });
    const measure = () => page.evaluate(() => {
      const box = (el: Element) => { const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right }; };
      const shown = (el: HTMLElement) => el.checkVisibility({ visibilityProperty: true }) && el.getClientRects().length > 0;
      const body = box(document.querySelector('#online-end .board-body')!), item = document.querySelector<HTMLElement>('#toast .toast-item.probe');
      // What the scrolling body clips is not on show: only the visible part of a line counts.
      const lines = [...document.querySelectorAll<HTMLElement>('#online-end :is(.go-score, .go-facts, #oe-note, #oe-rating, .award)')].filter(shown)
        .map(el => { const b = box(el); return { text: el.textContent ?? '', ...b, top: Math.max(b.top, body.top), bottom: Math.min(b.bottom, body.bottom) }; })
        .filter(b => b.bottom > b.top);
      const row = document.querySelector<HTMLElement>('#online-end .go-notice')!;
      return { lines, toast: item ? box(item) : null, rowHidden: row.hidden, row: box(row),
        buttons: [...document.querySelectorAll<HTMLElement>('#online-end .board-foot button')].filter(shown).map(box) };
    });
    try {
      await finishAnimations(page);
      const before = await measure();
      expect(before.rowHidden, 'no notice: no row').toBe(true);
      await page.evaluate(() => {
        const stack = document.getElementById('toast')!, item = document.createElement('button');
        for (const old of stack.querySelectorAll('.toast-item')) old.remove();
        item.type = 'button'; item.className = 'toast-item achtoast probe';
        item.innerHTML = '<span class="toast-copy"><span class="tt">Erster Sieg</span><span class="ts">Volker · Siege · 1</span><span class="ts tn">Belohnung bereit: 20 Gold</span></span>';
        stack.append(item); stack.hidden = false; stack.classList.add('show');
        window.__tick(2);
      });
      // The stack slides in by 12px (`#toast.show`): measure its resting place.
      await finishAnimations(page);
      const m = await measure();
      expect(m.rowHidden, 'the row opens with the notice').toBe(false);
      expect(m.toast!.top).toBeGreaterThanOrEqual(m.row.top - 2);
      expect(m.toast!.bottom).toBeLessThanOrEqual(m.row.bottom + 2);
      for (const line of m.lines) expect(overlaps(m.toast!, { ...line, top: line.top + 0.5, bottom: line.bottom - 0.5 }), `notice ${JSON.stringify(m.toast)} covers "${line.text}" ${JSON.stringify(line)}`).toBe(false);
      for (const button of m.buttons) expect(overlaps(m.toast!, button), 'notice covers a button').toBe(false);
      expect(m.buttons.length).toBe(before.buttons.length);
      m.buttons.forEach((button, i) => expect(Math.abs(button.top - before.buttons[i]!.top), 'button keeps its place when the notice shows').toBeLessThanOrEqual(2));
    } finally {
      await context.close();
    }
  });
}
