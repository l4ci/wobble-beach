import { expect, test } from '../support/test';
import { LANGS } from '../../src/i18n';
import { openVerifiedFrame } from './verified-frame';

// #2865: the lobby cards are narrow, so a long rule label pushed its "?" button under the control beside it.

/** The desktop size of the report, then the phone and small window sizes of the visual scenarios. */
const VIEWPORTS = ['1280x800', '1024x768', '871x553', '844x390', '740x360', '739x360', '667x375', '640x360', '390x844', '320x568'];

for (const locale of LANGS) test(`online lobby: no rule control covers a help button or is cut (${locale})`, async ({ page }) => {
  await openVerifiedFrame(page, 'online-lobby', 'custom-rules', 'noon', { locale });
  await page.evaluate(() => document.fonts.ready);
  const rules = page.locator('#rules-olcu-'), faults: string[] = [];
  let rows = 0;
  for (const viewport of VIEWPORTS) {
    const [width, height] = viewport.split('x').map(Number) as [number, number];
    await page.setViewportSize({ width, height });
    // The join card has a tab of its own (#3257): its button must stay beside the code field.
    // The menu rescales a frame after the resize, so the row is read until it stands.
    await page.locator('#ol-tab-join').click();
    if (width >= 740) await expect.poll(() => page.locator('.ol-code-row').evaluate(row => {
      const [code, join] = [...row.children].map(el => el.getBoundingClientRect());
      return join!.top < code!.bottom && join!.left >= code!.right;
    }), { message: `${viewport}: the join button stands beside the code field`, timeout: 1500 }).toBe(true);
    await page.locator('#ol-tab-create').click();
    for (const tab of await rules.getByRole('tab').all()) {
      await tab.click();
      const found = await rules.locator('[role=tabpanel]:visible .card-row').evaluateAll(els => els.map(row => {
        const box = (el: Element) => el.getBoundingClientRect(), inside = box(row);
        const label = row.querySelector('.rl')!, help = box(row.querySelector('.helpbtn')!);
        const controls = [...row.querySelectorAll('.dd-btn, .strip, .swt')].map(box);
        const hits = (a: DOMRect, b: DOMRect) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.1;
        const brokenWord = (el: Element) => {
          const text = el.firstChild as Text;
          return [...text.data.matchAll(/[^\s-]+/g)].some(word => {
            const range = document.createRange();
            range.setStart(text, word.index); range.setEnd(text, word.index + word[0].length);
            return new Set([...range.getClientRects()].map(r => Math.round(r.top))).size > 1;
          });
        };
        return [
          controls.length ? '' : 'has no control',
          controls.some(c => hits(c, help)) ? 'covers its help button' : '',
          [...controls, help].some(c => hits(c, box(label))) ? 'covers its label' : '',
          controls.some(c => c.right > inside.right + 0.5) ? 'leaves the row' : '',
          [...row.querySelectorAll('.dd-val')].some(v => v.scrollWidth > v.clientWidth) ? 'cuts its value' : '',
          brokenWord(label) ? 'breaks a word of its label' : '',
        ].filter(Boolean).map(fault => `${row.id} ${fault}`);
      }));
      rows += found.length;
      faults.push(...found.flat().map(fault => `${viewport} ${fault}`));
    }
  }
  expect(rows).toBe(17 * VIEWPORTS.length);
  expect(faults).toEqual([]);
});
