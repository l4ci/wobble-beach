import { expect, test } from '@playwright/test';
import { openScenario, buildUrl } from './scenario-page';
import { SCENARIOS, finishAnimations } from './scenarios';

// #1456: on a phone the rating row of the ranked end screen sat on the painted stats lines. Every row state, three phone widths:
// the row covers no text painted on the canvas (score, names, both stats lines) and no visible button.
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

type Box = { top: number; bottom: number; left: number; right: number };
const overlaps = (a: Box, b: Box) => a.top < b.bottom && b.top < a.bottom && a.left < b.right && b.left < a.right;

for (const [width, height] of WIDTHS) {
  test(`ranked end: the rating row clears the painted stats and the buttons at ${width} px @mobile`, async ({ browser }, info) => {
    const scenario = SCENARIOS.find(s => s.name === 'online-end-ranked-mobile')!;
    const { context, page } = await openScenario(browser, info, scenario, buildUrl(scenario));
    try {
      await page.setViewportSize({ width, height });
      await page.evaluate(() => window.__tick(4));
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
          const row = document.querySelector('#oe-rating')!;
          return { lines, row: box(row), rowShown: !(row as HTMLElement).hidden,
            buttons: [...document.querySelectorAll<HTMLElement>('button')].filter(b => b.checkVisibility({ visibilityProperty: true }) && b.getClientRects().length > 0).map(box) };
        });
        expect(m.rowShown, `${name}: row shown`).toBe(true);
        expect(m.lines.filter(l => /^(Längster Ballwechsel:|Schmetterbälle )/.test(l.text)), `${name}: both stats lines painted`).toHaveLength(2);
        expect(m.buttons.length, `${name}: Nochmal Ranked, Verlassen and the header buttons`).toBeGreaterThanOrEqual(3);
        for (const line of m.lines) expect(overlaps(m.row, line), `${name}: row ${JSON.stringify(m.row)} covers "${line.text}" ${JSON.stringify(line)}`).toBe(false);
        for (const button of m.buttons) expect(overlaps(m.row, button), `${name}: row covers a button`).toBe(false);
        expect(m.row.left, `${name}: row inside the screen`).toBeGreaterThanOrEqual(0);
        expect(m.row.right, `${name}: row inside the screen`).toBeLessThanOrEqual(width);
      }
    } finally {
      await context.close();
    }
  });
}

// AC-3: desktop and landscape keep the row in the bottom stack, above the awards (the #1424 layout).
test('ranked end: desktop and landscape keep the rating row in the bottom stack @desktop', async ({ browser }, info) => {
  const scenario = SCENARIOS.find(s => s.name === 'online-end-ranked')!;
  const { context, page } = await openScenario(browser, info, scenario, buildUrl(scenario));
  try {
    for (const [width, height] of [[1280, 800], [844, 390], [640, 360]] as const) {
      await page.setViewportSize({ width, height });
      await page.evaluate(() => { window.__wbDebug!.core!.host.S.online.rating = { kind: 'pending' } as never; window.__tick(2); });
      const at = await page.evaluate(() => {
        const row = document.querySelector<HTMLElement>('#oe-rating')!, next = row.nextElementSibling!;
        return { position: getComputedStyle(row).position, shown: !row.hidden, next: next.className };
      });
      expect(at, `${width}x${height}`).toEqual({ position: 'static', shown: true, next: 'awards' });
    }
  } finally {
    await context.close();
  }
});
