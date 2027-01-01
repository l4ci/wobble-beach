import { expect, test, type Page } from '../support/test';
import { openCase } from './open-case';
import { openVerifiedFrame } from './verified-frame';

// The one menu style (#3074), first on Settings; the rules are in docs/ui-library.md.
const TABS = ['general', 'input', 'display', 'sound'] as const;
const open = async (page: Page, width: number, height: number, locale = 'de') => {
  await page.setViewportSize({ width, height });
  await openCase(page, 'settings-default', { frame: true, query: `&locale=${locale}&verify=off` });
};

for (const [width, height] of [[1280, 800], [390, 844], [844, 390]] as const) {
  test(`Settings keeps its place on every tab and its controls follow the rules at ${width}x${height}`, async ({ page }) => {
    await open(page, width, height);
    const tops: number[] = [];
    for (const tab of TABS) {
      await page.click(`#settings-tab-${tab}`);
      const facts = await page.evaluate(tab => {
        const panel = document.getElementById(`s-${tab}`)!, css = (el: Element) => getComputedStyle(el);
        const shown = (selector: string) => [...panel.querySelectorAll<HTMLElement>(selector)].filter(el => el.offsetParent);
        return {
          top: document.getElementById('cardwrap')!.getBoundingClientRect().top,
          heights: shown('.btn, .chip, .dd-btn, .strip').map(el => el.offsetHeight), tabs: document.getElementById('settings-tabs')!.offsetHeight,
          corners: shown('.menu-card').map(el => css(el).borderTopLeftRadius), shadows: shown('.menu-card').map(el => css(el).boxShadow),
          fonts: [...new Set(shown('.card-row .rl').map(el => css(el).fontFamily.split(',')[0].replaceAll('"', '')))],
          blue: shown('.chip.on, .swt[aria-checked=true], .strip-opt[aria-pressed=true]').map(el => css(el).backgroundColor),
          loose: shown('.row').filter(el => !el.closest('.menu-card')).length,
          wide: document.getElementById('m-settings')!.scrollWidth - document.getElementById('m-settings')!.clientWidth,
        };
      }, tab);
      tops.push(facts.top);
      expect(facts.heights.filter(h => h !== 40), tab).toEqual([]);
      expect(facts.tabs, tab).toBe(42);   // icon above word (#3253)
      expect(new Set(facts.corners), tab).toEqual(new Set(['16px']));
      expect(new Set(facts.shadows), tab).toEqual(new Set(['none']));
      expect(facts.fonts, tab).toEqual(['Fredoka']);
      for (const colour of facts.blue) expect(colour, tab).toBe('rgb(39, 117, 214)');
      expect([facts.loose, facts.wide], tab).toEqual([0, 0]);
    }
    expect(new Set(tops).size, tops.join()).toBe(1);
  });
}

for (const [locale, width] of [['de', 390], ['en', 390], ['fr', 320]] as const) {
  test(`the four Settings tabs show their whole names in ${locale} at ${width}px`, async ({ page }) => {
    await open(page, width, 844, locale);
    const tabs = await page.locator('#settings-tabs [role=tab]').evaluateAll(all => all.map(el => ({ top: el.getBoundingClientRect().top, cut: el.scrollWidth > el.clientWidth + 1 || el.getBoundingClientRect().right > el.parentElement!.getBoundingClientRect().right })));
    expect(tabs.map(tab => tab.cut)).toEqual([false, false, false, false]);
    if (width === 390) expect(new Set(tabs.map(tab => tab.top)).size, 'one row').toBe(1);
  });
}

for (const [locale, width, height, tab] of [['de', 844, 390, 'sound'], ['de', 390, 480, 'general'], ['fr', 360, 640, 'display'], ['de', 1280, 480, 'display']] as const) {
  test(`the tab bar stays above the scrolled rows at ${width}x${height} in ${locale}`, async ({ page }) => {
    await open(page, width, height, locale);
    await page.click(`#settings-tab-${tab}`);
    // The single graphics effects make the Display tab long enough to scroll on a phone (#3260).
    if (tab === 'display') await page.locator('#c-graphics button').nth(2).click();
    const bar = () => page.evaluate(() => {
      const head = document.querySelector<HTMLElement>('.tab-head')!, r = head.getBoundingClientRect(), panel = document.getElementById('m-settings')!;
      // Every point of the bar, from the panel's top edge down and from side to side, shows the bar and never a row.
      const row = [0.02, 0.1, 0.5, 0.9, 0.97].flatMap(x => [1, r.height / 2, r.height - 2].map(y => document.elementFromPoint(r.left + r.width * x, r.top + y))).filter(el => el?.closest('.sect')).length;
      return { top: r.top, gap: r.top - panel.getBoundingClientRect().top, row, lines: new Set([...head.querySelectorAll('[role=tab]')].map(el => el.getBoundingClientRect().top)).size };
    });
    const rest = await bar();
    expect(rest).toMatchObject({ gap: 0, row: 0, lines: 1 });   // five icon tabs never wrap (#3253)
    const scrolled = await page.locator('#m-settings').evaluate(el => { el.scrollTop = el.scrollHeight; return el.scrollTop; });
    expect(scrolled, 'the rows scroll').toBeGreaterThan(20);
    expect(await bar()).toEqual(rest);

    // From the last control back to the first, by Tab key and the way the arrow keys and the gamepad scroll (gamepad-menu.spec.ts presses the real keys).
    const controls = page.locator(`#s-${tab} :is(button,input,a):visible:enabled`), count = await controls.count();
    const clear = () => page.evaluate(() => document.activeElement!.getBoundingClientRect().top - document.querySelector('.tab-head')!.getBoundingClientRect().bottom);
    expect(count).toBeGreaterThan(3);
    await controls.last().focus();
    for (let i = count - 2; i >= 0; i--) {
      await page.keyboard.press('Shift+Tab');
      if (await page.evaluate(tab => !document.activeElement?.closest(`#s-${tab}`), tab)) break;   // a group with one tab stop ends the way earlier
      expect(await clear(), `Tab, control ${i}`).toBeGreaterThanOrEqual(0);
    }
    await page.locator('#m-settings').evaluate(el => { el.scrollTop = el.scrollHeight; });
    for (let i = count - 1; i >= 0; i--) {
      await controls.nth(i).evaluate(el => { el.focus({ preventScroll: true }); el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); });
      expect(await clear(), `arrow keys, control ${i}`).toBeGreaterThanOrEqual(0);
    }
  });
}

// `.menu-card` clips what sticks out, so the panel's scrollWidth says nothing: measure every part against its card.
for (const [locale, width, percent] of [['de', 320, 100], ['pl', 320, 200], ['tr', 320, 200], ['de', 390, 200], ['fr', 390, 150]] as const) {
  test(`no row cuts its content or breaks a name into letters in ${locale} at ${width}px and ${percent} % text`, async ({ page }) => {
    await open(page, width, 844, locale);
    await page.evaluate(percent => { document.documentElement.style.fontSize = `${percent}%`; }, percent);
    for (const tab of TABS) {
      await page.click(`#settings-tab-${tab}`);
      const problems = await page.evaluate(tab => [...document.querySelectorAll<HTMLElement>(`#s-${tab} .menu-card`)].filter(card => card.offsetParent).flatMap(card => {
        const box = card.getBoundingClientRect(), left = box.left + card.clientLeft, right = left + card.clientWidth;
        return [...card.querySelectorAll<HTMLElement>('*')].filter(el => el.offsetParent && !el.closest('svg')).flatMap(el => {
          const range = document.createRange(); range.selectNodeContents(el);
          const text = !el.children.length && el.textContent!.trim() ? range.getBoundingClientRect() : null, r = el.getBoundingClientRect(), found: string[] = [];
          const name = `${el.tagName.toLowerCase()}#${el.id || el.closest('[id]')!.id} "${el.textContent!.trim().slice(0, 20)}"`;
          if (Math.max(r.right, text?.right ?? 0) > right + 0.5 || Math.min(r.left, text?.left ?? left) < left - 0.5) found.push(`${name} is cut by its card`);
          if (el.matches('.rl') && text) {
            // More lines than words (a long word may take a second line by hyphenation) means that the name has no room.
            const lines = Math.round(text.height / parseFloat(getComputedStyle(el).lineHeight)), words = el.textContent!.trim().split(/\s+/).length;
            if (lines > words + 1) found.push(`${name} takes ${lines} lines`);
          }
          return found;
        });
      }), tab);
      expect.soft(problems, tab).toEqual([]);
    }
  });
}

test('a new tab starts at its top', async ({ page }) => {
  await open(page, 844, 390);
  await page.click('#settings-tab-sound');
  await page.locator('#m-settings').evaluate(el => { el.scrollTop = 60; });
  await page.click('#settings-tab-display');
  expect(await page.locator('#m-settings').evaluate(el => el.scrollTop)).toBe(0);
});

// The Numbers page of the admin area (#3065) uses the slider styles in its own narrower cards.
for (const width of [390, 1280]) test(`the sliders of the admin numbers stay inside their cards at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 844 });
  await openCase(page, 'admin-numbers', { frame: true, query: '&locale=de&verify=off' });
  await expect(page.locator('.an-row .range-number-controls').first()).toBeVisible();
  expect(await page.locator('.an-row .range-number-controls').evaluateAll(all => all.map(el => Math.round(el.getBoundingClientRect().right - el.closest('.an-row')!.getBoundingClientRect().right)).filter(out => out > 0))).toEqual([]);
});

// Match Setup and the custom rules (#3075).
const openRules = async (page: Page, width: number, height: number, locale = 'de') => {
  await page.setViewportSize({ width, height });
  await openCase(page, 'setup-custom-rules', { frame: true, query: `&locale=${locale}&verify=off` });
};
const RULE_TABS = ['basic', 'environment', 'special'] as const;

for (const [width, height] of [[1280, 800], [390, 844], [844, 390]] as const) {
  test(`Match Setup and its custom rules follow the rules at ${width}x${height}`, async ({ page }) => {
    await openRules(page, width, height);
    for (const tab of RULE_TABS) {
      await page.click(`#tab-cu-${tab}`);
      const facts = await page.evaluate(() => {
        const panel = document.getElementById('m-step2')!, css = (el: Element) => getComputedStyle(el), game = document.getElementById('m-game')!;
        const shown = (root: Element, selector: string) => [...root.querySelectorAll<HTMLElement>(selector)].filter(el => el.offsetParent);
        const play = document.getElementById('m-play')!.getBoundingClientRect(), reset = document.getElementById('reset-cu-')!.getBoundingClientRect(), frame = panel.getBoundingClientRect();
        return {
          heights: shown(panel, '.btn, .primary, .dd-btn, .strip, .custom-rule-controls .tabrow').map(el => [el.id || el.parentElement!.id, el.offsetHeight] as const)
            // The footer's main button and its icon button are 48px (#3253), 40 on a low window.
            .filter(([id, h]) => h !== ((id === 'm-play' || id === 'reset-cu-') && innerHeight > 450 ? 48 : 40)),
          corners: [...new Set(shown(panel, '.menu-card:not(.fold-head)').map(   // the fold head is a button with a button's edge (#3257)
          el => `${css(el).borderTopLeftRadius} ${css(el).boxShadow}`))],
          loose: shown(game, '.row').filter(el => !el.closest('.menu-card')).length, cards: shown(game, '[role=tabpanel] .menu-card').length,
          headings: shown(game, '.section-head').length,
          help: shown(game, '.custom-rule-controls .card-row').filter(row => row.querySelector('.rl')!.parentElement!.children[1]?.querySelector('.helpbtn') === null).length,
          tab: css(document.querySelector('#tabs-cu- [aria-selected=true]')!).backgroundColor, picked: [...new Set(shown(game, '.strip-opt[aria-pressed=true], .swt[aria-checked=true]').map(el => css(el).backgroundColor))],
          wide: panel.scrollWidth - panel.clientWidth, footer: [play, reset].every(r => r.top >= frame.top && r.bottom <= frame.bottom + 1 && r.bottom <= innerHeight),
          order: reset.right <= play.left && Math.abs(reset.top - play.top) < 2,
        };
      });
      expect.soft(facts, tab).toEqual({ heights: [], corners: ['16px none'], loose: 0, cards: 1, headings: 1, help: 0, tab: 'rgb(255, 210, 31)', picked: ['rgb(39, 117, 214)'], wide: 0, footer: true, order: true });
    }
  });
}

for (const [width, height, tab] of [[390, 844, 'environment'], [844, 390, 'environment'], [844, 390, 'special'], [360, 640, 'basic']] as const) {
  test(`the rule tab bar stays above the scrolled rules (${tab}) at ${width}x${height}`, async ({ page }) => {
    await openRules(page, width, height);
    await page.click(`#tab-cu-${tab}`);
    const panel = page.locator('#m-step2'), first = page.locator(`#panel-cu-${tab} .card-row`).first();
    // Scroll until half of the first rule is behind the bar.
    await first.evaluate(el => { const box = document.getElementById('m-step2')!, head = document.querySelector('.tab-head')!.getBoundingClientRect(); box.scrollTop += el.getBoundingClientRect().top + el.getBoundingClientRect().height / 2 - box.getBoundingClientRect().top - head.height; });
    const bar = await page.evaluate(() => {
      const head = document.querySelector<HTMLElement>('.tab-head')!, r = head.getBoundingClientRect(), panel = document.getElementById('m-step2')!;
      return { gap: Math.round(r.top - panel.getBoundingClientRect().top), row: [0.02, 0.1, 0.5, 0.9, 0.97].flatMap(x => [1, r.height / 2, r.height - 2].map(y => document.elementFromPoint(r.left + r.width * x, r.top + y))).filter(el => el?.closest('[role=tabpanel]')).length };
    });
    expect(bar).toEqual({ gap: 0, row: 0 });
    // Back through the rules, by key and by the way the arrow keys and the gamepad scroll: no control stops behind the bar.
    const controls = page.locator(`#panel-cu-${tab} :is([role=combobox],.strip-opt,.swt):visible`), count = await controls.count();
    const clear = () => page.evaluate(() => document.activeElement!.getBoundingClientRect().top - document.querySelector('.tab-head')!.getBoundingClientRect().bottom);
    for (let i = count - 1; i >= 0; i--) {
      await controls.nth(i).evaluate(el => { el.focus({ preventScroll: true }); el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); });
      expect(await clear(), `control ${i}`).toBeGreaterThanOrEqual(-1);
    }
    // A new tab starts at its top, just below the bar.
    await panel.evaluate(el => { el.scrollTop = el.scrollHeight; });
    const next = tab === 'basic' ? 'environment' : 'basic';
    await page.locator(`#tab-cu-${next}`).evaluate((el: HTMLElement) => { el.click(); });
    expect(await page.locator(`#panel-cu-${next}`).evaluate(el => el.getBoundingClientRect().top - document.querySelector('.tab-head')!.getBoundingClientRect().bottom)).toBeGreaterThanOrEqual(-1);
  });
}

for (const [locale, width, percent] of [['de', 320, 100], ['pl', 320, 130], ['fr', 390, 150]] as const) {
  test(`no custom rule is cut by its card in ${locale} at ${width}px and ${percent} % text`, async ({ page }) => {
    await openRules(page, width, 844, locale);
    await page.evaluate(percent => { document.documentElement.style.fontSize = `${percent}%`; }, percent);
    for (const tab of RULE_TABS) {
      await page.click(`#tab-cu-${tab}`);
      expect.soft(await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('#m-step2 .menu-card')].filter(card => card.offsetParent).flatMap(card => {
        const right = card.getBoundingClientRect().right;
        return [...card.querySelectorAll<HTMLElement>('.rl,.helpbtn,.strip,.strip-opt,.swt,.dd-btn')].filter(el => el.offsetParent && (el.getBoundingClientRect().right > right || el.scrollWidth > el.clientWidth + 1)).map(el => `${el.className} ${el.textContent}`);
      })), tab).toEqual([]);
    }
  });
}

// A label that wraps inside a strip must not make the strip higher than 40px, in any language and on every screen with rule strips.
const STRIP_SCREENS = [['setup-bot', 'bot', ''], ['setup-custom-rules', 'custom-rules', 'cu-'], ['tournament-setup', 'rules-custom', 'tcu-'], ['online-lobby', 'default', ''], ['online-lobby', 'custom-rules', 'olcu-']] as const;
for (const [id, state, prefix] of STRIP_SCREENS) test(`rule strips keep 40px in all 8 languages at 320 and 390 px (${id}, ${state})`, async ({ page }) => {
  test.setTimeout(120_000);
  const wrong: string[] = [], wrapped: string[] = [];
  for (const locale of ['da', 'de', 'en', 'es', 'fr', 'it', 'pl', 'tr']) for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await openVerifiedFrame(page, id, state, 'noon', { locale });
    const measure = async () => {
      const strips = await page.locator('.strip:visible').evaluateAll(all => all.map(el => {
        const lines = Math.max(...[...el.children].map(option => { const range = document.createRange(); range.selectNodeContents(option); return Math.round(range.getBoundingClientRect().height / parseFloat(getComputedStyle(option).lineHeight)); }));
        const broken = [...el.children].filter(option => { const range = document.createRange(); range.selectNodeContents(option); return Math.round(range.getBoundingClientRect().height / parseFloat(getComputedStyle(option).lineHeight)) > option.textContent!.trim().split(/\s+/).length; }).map(option => option.textContent);
        const box = el.getBoundingClientRect(), out = [...el.children].some(option => option.getBoundingClientRect().right > box.right + 0.5);
        return { id: el.closest('[id]')!.id, height: (el as HTMLElement).offsetHeight, lines, broken, out };
      }));
      expect(strips.length, `${locale} ${width}`).toBeGreaterThan(0);
      for (const strip of strips) {
        const line = `${locale} ${width} ${strip.id}: ${strip.lines} lines, ${strip.height}px`;
        if (strip.height !== 40 || strip.out) wrong.push(line);
        for (const label of strip.broken) wrong.push(`${line}, "${label}" breaks inside a word`);
        if (strip.lines > 1) wrapped.push(line);
      }
    };
    await measure();
    if (prefix === 'tcu-') { await page.locator('#t-rules-edit').click(); await measure(); }
    // The basic tab holds Sets and Lead; the other tabs have no strip.
    if (prefix) await expect(page.locator(`#${prefix}deuce .strip, #${prefix}deuce.strip`)).toBeVisible();
  }
  await test.info().attach('wrapped strips', { body: wrapped.join('\n'), contentType: 'text/plain' });
  expect([...new Set(wrong)]).toEqual([]);
});
