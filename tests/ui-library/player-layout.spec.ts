import { expect, test, type Page } from '@playwright/test';
import { openVerifiedFrame } from './verified-frame';
import { LANGS } from '../../src/i18n/registry';

// The profile of another player (#3138): in every language and size all texts stay whole and apart, and the picture keeps its place and height in every state.
// One player needs more room on an upright phone: the longest name with a rating in both modes takes one line of labels more.
const SIZES = [[1280, 800], [390, 844], [320, 568], [844, 390], [568, 320]] as const;
const STATES = [['player', 'public'], ['player', 'loading'], ['player', 'not-found'], ['player', 'offline'], ['player', 'private'], ['player', 'no-outfit'], ['player', 'long-name'],
  ['player-modes', 'both-provisional'], ['player-modes', 'long'], ['player-own', 'own-friends'], ['player-friends', 'friends-mark']] as const;

const look = (page: Page) => page.evaluate(async () => {
  await document.fonts.ready; await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
  const out: string[] = [], card = document.getElementById('m-player')!, hero = card.querySelector('.me-hero')!, picture = hero.getBoundingClientRect();
  const run = (el: Element) => { const r = document.createRange(); r.selectNodeContents(el); return r.getBoundingClientRect(); };
  const name = (el: Element) => `${el.className || el.id} "${el.textContent}"`;
  const inside = (box: Element, parts: Element[]) => {
    const outer = box.getBoundingClientRect();
    for (const el of parts) { const r = run(el); if (r.left < outer.left - .5 || r.right > outer.right + .5 || r.top < outer.top - 6 || r.bottom > outer.bottom + 3) out.push(`${name(el)} is cut by ${box.className}`); }
    parts.forEach((a, i) => parts.slice(i + 1).forEach(b => {
      const x = run(a), y = run(b);
      if (Math.min(x.right, y.right) - Math.max(x.left, y.left) > .5 && Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top) > 6) out.push(`${name(a)} overlaps ${name(b)}`);
    }));
  };
  const who = [...hero.querySelectorAll('.me-name, .me-tag, .pcard-status, .pcard-retry')];
  inside(hero, who);
  for (const box of card.querySelectorAll('.st-tile, .st-record, .pcard-h2h')) inside(box, [...box.querySelectorAll(box.matches('.st-record') ? '[data-stat]' : 'b, span')]);
  for (const box of card.querySelectorAll('.me-tag, #pl-actions button, #pl-own-text')) if (box.getClientRects().length) inside(box, [box]);
  const figure = hero.querySelector('.beach-figure')?.getBoundingClientRect();
  if (figure) {
    if (figure.top < picture.top || figure.bottom > picture.bottom) out.push('the wobble leaves its picture');
    for (const text of who) if (run(text).left < figure.right - figure.width * .12) out.push(`${name(text)} touches the wobble`);
  }
  if (card.scrollWidth > card.clientWidth) out.push('the card scrolls sideways');
  return { out, picture: `${Math.round(picture.top)} +${Math.round(picture.height)}` };
});

for (const lang of LANGS) {
  test(`player profile keeps its texts whole and its picture in place in all sizes (${lang})`, async ({ page }) => {
    const pictures = new Map<string, string[]>();
    for (const [id, state] of STATES) {
      await openVerifiedFrame(page, id, state, 'noon', { locale: lang });
      for (const [width, height] of SIZES) {
        await page.setViewportSize({ width, height });
        const { out, picture } = await look(page), size = `${width}x${height}`;
        expect.soft(out, `${id}/${state} ${size}`).toEqual([]);
        if (state === 'long' && height > width) { expect.soft(Number(picture.split('+')[1]), size).toBeLessThanOrEqual(166); continue; }
        pictures.set(size, [...pictures.get(size) ?? [], `${picture} ${state}`]);
      }
    }
    for (const [size, seen] of pictures) expect.soft(new Set(seen.map(s => s.replace(/ \S+$/, ''))).size, `${size}: ${seen.join(', ')}`).toBe(1);
  });
}
