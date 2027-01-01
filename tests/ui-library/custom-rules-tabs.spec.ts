import { expect, test } from '../support/test';
import { openVerifiedFrame } from './verified-frame';
import { LANGS } from '../../src/i18n';

test.describe.configure({ mode: 'parallel' });

const screens = [
  ['solo', 'setup-custom-rules', 'custom-rules', 'cu-'],
  ['tournament', 'tournament-rules-popup', 'open', 'tcu-'],
  ['online', 'online-lobby', 'custom-rules', 'olcu-'],
] as const;

test('solo help coverage has seventeen explanations', async ({ page }) => {
  await openVerifiedFrame(page, 'setup-custom-rules', 'custom-rules');
  const facts = await page.locator('#m-game').evaluate(el => ({ tips: el.querySelectorAll('.custom-rule-controls .helpbtn').length, tabs: el.querySelectorAll('[role=tab]').length }));
  console.log('BASE/BRANCH RULE COVERAGE', facts);
  expect(facts.tips).toBe(17);
});

for (const [screen, id, state, prefix] of screens) {
  test(`${screen} has three rule tabs, seventeen help tips and preserves picks`, async ({ page }) => {
    await openVerifiedFrame(page, id, state, 'noon', { locale: 'en' });
    const root = page.locator(`#rules-${prefix}`);
    await expect(root.getByRole('tab')).toHaveCount(3);
    await expect(root.getByRole('tab', { name: /^Basic/ })).toHaveAttribute('aria-selected', 'true');
    await expect(root.locator('.helpbtn')).toHaveCount(17);
    await expect(root.locator('[role=tabpanel]:visible .row')).toHaveCount(5);
    const points = page.locator(`#${prefix}points [role=combobox]`);
    await points.press('Enter'); await points.press('End'); await points.press('Enter');
    await expect(points).toContainText('25');
    const basic = root.getByRole('tab', { name: /^Basic/ });
    await expect(basic).toHaveAttribute('data-changed', 'true');
    await basic.press('ArrowRight');
    await expect(root.getByRole('tab', { name: /^Environment/ })).toBeFocused();
    await expect(root.locator('[role=tabpanel]:visible .row')).toHaveCount(8);
    await root.getByRole('tab', { name: /^Special/ }).click();
    await expect(root.locator('[role=tabpanel]:visible .row')).toHaveCount(4);
    const help = page.locator(`#r-${prefix}catchup .helpbtn`);
    const toggle = page.locator(`#${prefix}catchup .swt`);
    const before = await toggle.getAttribute('aria-checked');
    await help.hover(); await expect(root.getByRole('tooltip', { includeHidden: false })).toBeVisible();
    await page.mouse.move(0, 0);
    await help.press('Enter');
    await expect(help).toHaveAttribute('aria-expanded', 'true');
    await expect(root.getByRole('tooltip', { includeHidden: false })).toContainText('leading');
    await help.press('Escape');
    await expect(help).toHaveAttribute('aria-expanded', 'false');
    await expect(toggle).toHaveAttribute('aria-checked', before!);
    await basic.click(); await expect(points).toContainText('25');
  });
}

for (const [screen, id, state, prefix] of screens) for (const locale of ['de', 'en', 'es', 'it', 'pl', 'fr', 'tr', 'da']) {
  test(`${screen} rule tabs and tips fit 320px with 130% text in ${locale}`, async ({ page }, info) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await openVerifiedFrame(page, id, state, 'noon', { locale });
    await page.evaluate(prefix => {
      const sizes = [...document.querySelectorAll<HTMLElement>(`#rules-${prefix} *`)].map(el => [el, parseFloat(getComputedStyle(el).fontSize)] as const);
      for (const [el, size] of sizes) el.style.fontSize = `${size * 1.3}px`;
    }, prefix);
    const root = page.locator(`#rules-${prefix}`);
    if (locale === 'de') {
      await root.locator('.tabrow').scrollIntoViewIfNeeded();
      await page.screenshot({ path: info.outputPath(`${screen}-tabs-320-text130.png`) });
    }
    for (const tab of await root.getByRole('tab').all()) {
      await tab.click();
      expect(await tab.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
      // Enlarged text may move a tab to a second line, but never past the edge of the row, which cuts it off (#2986).
      expect(await tab.evaluate(el => { const tab = el.getBoundingClientRect(), row = el.parentElement!.getBoundingClientRect(); return tab.left >= row.left && tab.right <= row.right; }), 'the tab stays inside its row').toBe(true);
      for (const help of await root.locator('[role=tabpanel]:visible .helpbtn').all()) {
        await help.click();
        const tip = root.locator('[role=tooltip]:visible');
        await expect(tip).toBeVisible();
        expect(await tip.textContent()).not.toContain('menu.setup.');
        const box = (await tip.boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(320);
        await help.press('Escape');
      }
    }
    expect(await page.locator('html').evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0);
    if (locale === 'de') await page.screenshot({ path: info.outputPath(`${screen}-320-text130.png`) });
  });
}

// #2986: every screen with the shared rule tabs, on the phones of the ticket. `open` shows the Custom rules where the case starts without them.
const tabScreens = [
  { screen: 'create room', id: 'online-lobby', state: 'custom-rules', prefix: 'olcu-' },
  { screen: 'match against the bot', id: 'setup-bot', state: 'bot', prefix: 'cu-', open: '#c-rules > :nth-child(2)' },
  { screen: 'two players on one device', id: 'setup-custom-rules', state: 'custom-rules', prefix: 'cu-' },
  { screen: 'tournament', id: 'tournament-rules-popup', state: 'open', prefix: 'tcu-' },
  { screen: 'tournament room', id: 'cup-new', state: 'custom', prefix: 'cupcu-' },
  { screen: 'friend challenge', id: 'friend-challenge', state: 'rules-custom', prefix: 'fccu-' },
] as const;

test.describe('rule tabs on a phone (#2986)', () => {
  test.use({ hasTouch: true });
  for (const target of tabScreens) for (const locale of LANGS) {
    test(`${target.screen} keeps every word of the rule tabs in one piece in ${locale}`, async ({ page }) => {
      for (const [width, height] of [[390, 844], [360, 640], [320, 568]]) {
        await page.setViewportSize({ width, height });
        await openVerifiedFrame(page, target.id, target.state, 'noon', { locale });
        if ('open' in target) { await page.locator('#m-rules-head').click(); await page.locator(target.open).click(); }
        const row = page.locator(`#rules-${target.prefix} .tabrow`);
        await expect(row).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        const facts = await row.evaluate(el => {
          const tabs = [...el.querySelectorAll<HTMLElement>('[role=tab]')];
          // The widest case: every tab carries the dot of a changed rule.
          for (const tab of tabs) tab.setAttribute('data-changed', 'true');
          const clip = el.getBoundingClientRect(), left = clip.left + el.clientLeft, right = left + el.clientWidth;
          return tabs.map(tab => {
            const node = tab.firstChild as Text, range = document.createRange();
            const text = node.data, box = tab.getBoundingClientRect(), hit = getComputedStyle(tab, '::before');
            const words = [...text.matchAll(/\S+/g)].map(word => {
              range.setStart(node, word.index); range.setEnd(node, word.index + word[0].length);
              const rects = [...range.getClientRects()];
              return { lines: new Set(rects.map(r => Math.round(r.top))).size, inside: rects.every(r => r.left >= left - .5 && r.right <= right + .5 && r.left >= box.left - .5 && r.right <= box.right + .5) };
            });
            return { text, broken: words.some(w => w.lines > 1), cut: words.some(w => !w.inside) || box.left < left - .5 || box.right > right + .5 || clip.left < 0 || clip.right > innerWidth,
              font: parseFloat(getComputedStyle(tab).fontSize), height: Math.round(box.height), touch: Math.round(parseFloat(hit.height)) };
          });
        });
        console.log(`RULE TABS ${target.screen} ${locale} ${width}x${height}: ${facts.map(f => `${f.text}${f.broken ? ' BROKEN' : ''}${f.cut ? ' CUT' : ''} ${f.font}px h${f.height} touch${f.touch}`).join(' | ')}`);
        expect(facts).toHaveLength(3);
        for (const fact of facts) {
          expect.soft(fact.broken, `${width}x${height}: "${fact.text}" breaks inside a word`).toBe(false);
          expect.soft(fact.cut, `${width}x${height}: "${fact.text}" is cut off`).toBe(false);
          expect.soft(fact.font, `${width}x${height}: "${fact.text}" font size`).toBeGreaterThanOrEqual(13);
          expect.soft(fact.touch, `${width}x${height}: "${fact.text}" touch height`).toBeGreaterThanOrEqual(44);
        }
      }
    });
  }

  test('tabs that find no room in one row stack without covering each other', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await openVerifiedFrame(page, 'online-lobby', 'custom-rules', 'noon', { locale: 'pl' });
    const row = page.locator('#rules-olcu- .tabrow');
    await row.evaluate(el => { el.style.width = '114px'; el.scrollIntoView({ block: 'center' }); });   // the lobby in the game at 320x390
    const areas = await row.getByRole('tab').evaluateAll(tabs => tabs.map(tab => {
      const box = tab.getBoundingClientRect(), hit = getComputedStyle(tab, '::before'), top = box.top + parseFloat(hit.top);
      return { top, bottom: top + parseFloat(hit.height) };
    }));
    expect(areas).toHaveLength(3);
    for (const [i, area] of areas.entries()) {
      expect(area.bottom - area.top, `tab ${i + 1} touch height`).toBeGreaterThanOrEqual(44);
      if (i) expect(area.top, `tab ${i + 1} starts below tab ${i}`).toBeGreaterThanOrEqual(areas[i - 1].bottom - .5);
    }
  });
});
