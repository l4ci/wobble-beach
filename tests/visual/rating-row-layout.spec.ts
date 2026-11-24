import { expect, test } from '@playwright/test';
import { daGame } from '../../src/i18n/lang/da/game';
import { deGame } from '../../src/i18n/lang/de/game';
import { enGame } from '../../src/i18n/lang/en/game';
import { esGame } from '../../src/i18n/lang/es/game';
import { frGame } from '../../src/i18n/lang/fr/game';
import { itGame } from '../../src/i18n/lang/it/game';
import { plGame } from '../../src/i18n/lang/pl/game';
import { trGame } from '../../src/i18n/lang/tr/game';
import { PRESETS } from './presets';
import { openScenario, buildUrl } from './scenario-page';
import { SCENARIOS, finishAnimations } from './scenarios';

// #1456: on a phone the rating row of the ranked end screen sat on the painted stats lines. Every row state, every language, three
// phone widths, each page opened at its width (no resize after boot): the row covers no text painted on the canvas (score, names,
// both stats lines) and no visible button, and keeps a side margin inside the page.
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
  test(`ranked end (${lang}): the rating row clears the painted stats and the buttons at ${width} px @mobile`, async ({ browser }, info) => {
    const scenario = SCENARIOS.find(s => s.name === 'online-end-ranked-mobile')!;
    const preset = { ...PRESETS[scenario.preset], 'bv.settings': JSON.stringify({ ...JSON.parse(PRESETS[scenario.preset]['bv.settings']), lang }) };
    const { context, page } = await openScenario(browser, info, scenario, buildUrl(scenario), { viewport: { width, height }, preset });
    const stats = [lead(game['hud.stats.longest']), lead(game['hud.stats.smashFault'])];
    try {
      for (const [name, rating] of Object.entries(STATES)) {
        await page.evaluate((r) => { window.__wbDebug!.core!.host.S.online.rating = r as never; window.__tick(2); }, rating);
        await finishAnimations(page);
        const m = await page.evaluate(() => {
          const lines: { text: string; top: number; bottom: number; left: number; right: number }[] = [];
          const original = CanvasRenderingContext2D.prototype.fillText;
          CanvasRenderingContext2D.prototype.fillText = function(text, x, y, maxWidth) {
            if (text.trim()) {
              const t = this.measureText(text), tr = this.getTransform(), pad = this.lineWidth / 2;
              const canvas = this.canvas as HTMLCanvasElement, rect = canvas.getBoundingClientRect();
              const [a, b] = [[x - t.actualBoundingBoxLeft - pad, y - t.actualBoundingBoxAscent - pad], [x + t.actualBoundingBoxRight + pad, y + t.actualBoundingBoxDescent + pad]]
                .map(([px, py]) => new DOMPoint(px, py).matrixTransform(tr));
              lines.push({ text, left: rect.left + a.x * rect.width / canvas.width, right: rect.left + b.x * rect.width / canvas.width,
                top: rect.top + a.y * rect.height / canvas.height, bottom: rect.top + b.y * rect.height / canvas.height });
            }
            if (maxWidth === undefined) original.call(this, text, x, y); else original.call(this, text, x, y, maxWidth);
          };
          try { window.__tick(1); } finally { CanvasRenderingContext2D.prototype.fillText = original; }
          const box = (el: Element) => { const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right }; };
          const row = document.querySelector<HTMLElement>('#oe-rating')!;
          return { lines, row: box(row), rowShown: !row.hidden, text: row.textContent, font: getComputedStyle(row).fontFamily,
            page: document.documentElement.clientWidth, inner: innerWidth, overflow: row.scrollWidth > row.clientWidth,
            buttons: [...document.querySelectorAll<HTMLElement>('button')].filter(b => b.checkVisibility({ visibilityProperty: true }) && b.getClientRects().length > 0).map(box) };
        });
        const at = `${lang} ${width} ${name} "${m.text}"`;
        console.log(`MEASURE ${info.project.name} ${at}: row ${m.row.left.toFixed(1)}..${m.row.right.toFixed(1)} x ${m.row.top.toFixed(1)}..${m.row.bottom.toFixed(1)}, page ${m.page}, inner ${m.inner}, font ${m.font}`);
        expect(m.rowShown, `${at}: row shown`).toBe(true);
        expect(m.page, `${at}: the page is as wide as the screen`).toBe(width);
        expect(m.lines.filter(l => stats.some(s => l.text.startsWith(s))), `${at}: both stats lines painted`).toHaveLength(2);
        expect(m.buttons.length, `${at}: Nochmal Ranked, Verlassen and the header buttons`).toBeGreaterThanOrEqual(3);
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

// AC-3: desktop and landscape keep the row in the bottom stack, above the awards (the #1424 layout).
for (const [width, height] of [[1280, 800], [844, 390], [640, 360]] as const) {
  test(`ranked end: the rating row stays in the bottom stack at ${width}x${height} @desktop`, async ({ browser }, info) => {
    const scenario = SCENARIOS.find(s => s.name === 'online-end-ranked')!;
    const { context, page } = await openScenario(browser, info, scenario, buildUrl(scenario), { viewport: { width, height } });
    try {
      await page.evaluate(() => { window.__wbDebug!.core!.host.S.online.rating = { kind: 'pending' } as never; window.__tick(2); });
      const at = await page.evaluate(() => {
        const row = document.querySelector<HTMLElement>('#oe-rating')!, next = row.nextElementSibling!;
        return { position: getComputedStyle(row).position, shown: !row.hidden, next: next.className };
      });
      expect(at).toEqual({ position: 'static', shown: true, next: 'awards' });
    } finally {
      await context.close();
    }
  });
}
