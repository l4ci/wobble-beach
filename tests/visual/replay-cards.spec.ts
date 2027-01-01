import { expect, test, type Page } from '../support/test';
import { contrast, parseColor } from '../support/contrast';
import { LANGS } from '../../src/i18n/registry';
import type { ReplayDoc } from '../../src/storage/replay-codec';
import { ReplayStore } from '../../src/storage/replay-store';
import { replayFixture } from '../support/replay-fixture';
import { seedPage } from './boot-page';
import { PRESETS } from './presets';

// The replay cards (#2883): in every language and size all texts stay whole and apart, also with the longest names.
const SIZES = [[1280, 800], [390, 844], [844, 390]] as const;
const LONG = ['WWWWWWWWWWWWWWWWWW', 'Maximiliane-Sophie'] as [string, string];

/** Five real replays with the longest names; the last one no longer fits the game. */
function store(): Record<string, string> {
  const values: Record<string, string> = {};
  const replays = new ReplayStore({ get: key => values[key] ?? null, set: (key, value) => { values[key] = value; }, remove: key => { delete values[key]; } });
  const add = (id: string, hoursAgo: number, rules: Parameters<typeof replayFixture>[1], patch: Partial<ReplayDoc>) => {
    if (!replays.save({ ...replayFixture(120, rules).doc, id, createdAt: Date.now() - hoursAgo * 3_600_000, names: LONG, score: [21, 19], sets: [2, 1], ...patch })) throw new Error('fixture refused');
  };
  add('win', 0, { mode: 'bot', level: 2, setsMode: 1 }, {});
  add('loss', 1, { mode: 'online' }, { ownSide: 1, countries: ['DE', 'NL'] });
  add('tour', 24, { mode: 'tournament' }, { tournament: { round: 'Quarterfinal', matchIndex: 3 }, ownSide: 1, sets: [0, 2] });
  add('two', 400, { mode: '2p' }, {});
  add('old', 500, { mode: 'online' }, { ownSide: 0, finalChecksum: 1 });
  return values;
}
const REPLAYS = store();

async function openReplays(page: Page, lang: string, replays = REPLAYS): Promise<void> {
  await seedPage(page, { preset: { ...PRESETS.player, ...replays }, clear: true });
  await page.goto(`/dist/${lang}/index.html#/replays`);
  await expect(page.locator('html')).toHaveAttribute('lang', lang);
  await expect(page.locator('#replays-list article')).toHaveCount(Object.keys(replays).length ? 5 : 0);
  await expect(page.locator('#replays-list .beach').first()).toBeVisible();
  // A row draws its two figures once it comes into view.
  for (const row of await page.locator('#replays-list .rp-two').all()) await row.scrollIntoViewIfNeeded();
  await expect(page.locator('#replays-list canvas:not([data-ready])')).toHaveCount(0);
  // Back to the top, where the checks start. The empty list has no card.
  if (Object.keys(replays).length) await page.locator('#replays-list article').first().evaluate(el => el.scrollIntoView({ block: 'end' }));
  await page.evaluate(() => document.fonts.ready);
}

/** The wobbles are drawn again for a new size, so a check waits two frames. */
async function resize(page: Page, width: number, height: number): Promise<void> {
  await page.setViewportSize({ width, height });
  await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
}

/** Every text that leaves its box or its card, and every label or score that touches a wobble. */
const faults = (page: Page) => page.evaluate(() => {
  const out: string[] = [], host = document.querySelector<HTMLElement>('#m-replays')!;
  const run = (el: Element) => { const r = document.createRange(); r.selectNodeContents(el); return r.getBoundingClientRect(); };
  const seen = (el: Element) => el.getClientRects().length > 0;
  for (const el of [...host.querySelectorAll<HTMLElement>('.rp-title, .rp-sub, .rp-tag, .rp-score, .btn, .rp-note, .rp-keeps, .empty-title, .empty-state p, .rp-share-side :is(h3, p, span)')].filter(seen)) {
    const text = run(el), outer = (el.closest('.beach, .rp-card, .btn, .rp-share') ?? host).getBoundingClientRect(), name = `${el.className || el.id} "${el.textContent}"`;
    // The card body scrolls: only its sides cut a text.
    const tall = el.closest('.beach, .rp-card, .btn') ? outer : { top: -Infinity, bottom: Infinity };
    if (text.left < outer.left - .5 || text.right > outer.right + .5 || text.top < tall.top - 1 || text.bottom > tall.bottom + 1) out.push(`${name} leaves its box`);
    if (el.scrollWidth > el.clientWidth + 1 && el.clientWidth) out.push(`${name} is cut`);
  }
  for (const card of [...host.querySelectorAll('.rp-card')].filter(seen)) {
    const buttons = [...card.querySelectorAll('button')].filter(seen).map(b => b.getBoundingClientRect()), box = card.getBoundingClientRect();
    if (buttons.some(b => b.left < box.left || b.right > box.right || b.bottom > box.bottom)) out.push(`a button leaves the card "${card.textContent}"`);
    if (buttons.some((a, i) => buttons.slice(i + 1).some(b => a.right > b.left && b.right > a.left && a.bottom > b.top && b.bottom > a.top))) out.push(`buttons overlap in "${card.textContent}"`);
    const ask = [...card.querySelectorAll('.btn')].filter(seen).map(b => Math.round(b.getBoundingClientRect().top));
    if (new Set(ask).size > 1) out.push(`the buttons need two rows in "${card.textContent}"`);   // the row would jump when the countdown leaves the label
    // The canvas is wider than the wobble: its middle 76% hold the body.
    for (const figure of card.querySelectorAll('.beach-figure')) {
      const f = figure.getBoundingClientRect(), score = run(card.querySelector('.rp-score')!);
      if (score.left < f.right - f.width * .12 && score.right > f.left + f.width * .12) out.push(`the score touches a wobble in "${card.textContent}"`);
    }
  }
  if (host.scrollWidth > host.clientWidth) out.push('the replays scroll sideways');
  return out;
});

for (const lang of LANGS) {
  test(`replay cards keep every text whole and apart in all sizes (${lang}) @desktop`, async ({ page }) => {
    await openReplays(page, lang);
    const check = async (state: string) => {
      for (const [width, height] of SIZES) {
        await resize(page, width, height);
        expect.soft(await faults(page), `${state} ${width}x${height}`).toEqual([]);
      }
    };
    await check('list');
    await page.click('#rp-more-0'); await check('actions');
    await page.click('.popup-menu [data-entry="delete"]'); await page.click('#rp-del-4'); await check('delete');
    const picture = page.locator('#replays-list .rp-pic').first();
    await expect(picture).toHaveCSS('cursor', 'auto');
    await picture.click(); await expect(page.locator('#m-replays'), 'the picture does not play while Delete asks').toBeVisible();
    await expect(page.locator('#rp-del-0-go')).toBeVisible();
    await page.click('#rp-del-0-cancel'); await page.click('#rp-more-1'); await page.click('.popup-menu [data-entry="share"]');
    await check('share question');
    // This build has no server to publish to: show the panel as it is once the link exists.
    await page.evaluate(() => {
      const show = (id: string, on: boolean) => { document.getElementById(id)!.hidden = !on; };
      for (const id of ['rp-share-title', 'rp-share-text', 'rp-share-cancel', 'rp-share-go']) show(id, false);
      for (const id of ['rp-share-made', 'rp-share-copy', 'rp-share-done']) show(id, true);
      document.getElementById('rp-share-link')!.textContent = 'https://wobble-beach.gg/#replay=d4d8b6a4-0b6e-4d68-9a86-d6b8e0a4b66d';
    });
    await check('created link');
    const texts = ((await import(`../../src/i18n/lang/${lang}/index.ts`)) as Record<string, Record<string, string>>)[lang]!;
    for (const status of ['shared', 'copyFailed'] as const) {
      await page.evaluate(text => { const el = document.getElementById('rp-share-status')!; el.textContent = text; el.hidden = false; }, texts[`screens.replays.${status}`]!);
      await check(`created link, ${status}`);
    }
  });
  test(`the replay notices keep every text whole in all sizes (${lang}) @desktop`, async ({ page }) => {
    await openReplays(page, lang);
    await page.evaluate(() => { for (const id of ['replays-notice', 'replays-offline']) document.getElementById(id)!.hidden = false; });
    for (const [width, height] of SIZES) {
      await resize(page, width, height);
      await expect(page.locator('#m-replays .rp-note:visible')).toHaveCount(2);
      expect.soft(await faults(page), `${width}x${height}`).toEqual([]);
    }
  });
  test(`the empty replay list keeps every text whole in all sizes (${lang}) @desktop`, async ({ page }) => {
    await openReplays(page, lang, {});
    for (const [width, height] of SIZES) {
      await resize(page, width, height);
      await expect(page.locator('#replays-list .empty-title')).toBeVisible();
      expect.soft(await faults(page), `${width}x${height}`).toEqual([]);
    }
  });
}

test('replay card texts reach 4.5:1 on their own backgrounds @desktop', async ({ page }) => {
  await openReplays(page, 'de');
  const pairs = await page.locator('#replays-list').evaluate(host => ([['.rp-tag.win', '.rp-tag'], ['.rp-tag.loss', '.rp-tag'], ['.rp-sub', '.rp-card'], ['.rp-vs', '.rp-card'], ['.replay-delete', '.btn']] as const).map(([text, bg]) => {
    const el = host.querySelector(text)!;
    return { name: text, text: getComputedStyle(el).color, bg: getComputedStyle(el.closest(bg)!).backgroundColor };
  }));
  for (const p of pairs) expect(contrast(parseColor(p.text), parseColor(p.bg)), p.name).toBeGreaterThanOrEqual(4.5);
});
