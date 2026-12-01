import { expect, test } from '@playwright/test';
import { openVerifiedFrame } from './verified-frame';

// #1784 F2: while a web face still loads (`font-display: swap`), the stack's metric-matched "… Fallback" face draws the
// text. It is a local Arial scaled to the web font (src/styles/fonts.css), so the swap must not move the layout. The scale
// matches the average glyph width, not each word: a label set in the fallback alone keeps the web font's line height within
// 1 px and its width within 5 % (the unmatched system-ui and Impact were up to 13 % and 21 % off, and 2 to 5 px in height).
// "Credits" stays within 1 px: WebKit measured that link about 4 px wider while the fallback showed (.rota/KNOWLEDGE.md,
// "Fonts must settle before measuring").
const samples: { family: string; weight: number; size: number; text: string }[] = [
  ...['Credits', 'Settings', 'Quick match', 'Play online', 'Tournament', 'Wardrobe', 'Statistics'].flatMap(text => [
    { family: 'Fredoka', weight: 500, size: 16, text },
    { family: 'Fredoka', weight: 700, size: 15, text },
  ]),
  ...['Settings', 'Game over', 'Tournament', 'Weekly event'].map(text => ({ family: 'Luckiest Guy', weight: 400, size: 22, text })),
];

test('the metric-matched fallback faces keep the width and line height of the web fonts', async ({ page }) => {
  await openVerifiedFrame(page, 'line-chart', 'readout');
  const { rows, faces } = await page.evaluate(async list => {
    await Promise.all(list.map(s => document.fonts.load(`${s.weight} ${s.size}px "${s.family}"`, s.text)));
    // The fallback faces load asynchronously as well (local() is a font load). Load every face measured below and read
    // its status; load() rejects when a local font is missing, which the status then reports as 'error'.
    await Promise.all(list.map(s => document.fonts.load(`${s.weight} ${s.size}px "${s.family} Fallback"`, s.text).catch(() => [])));
    const faces = [...document.fonts].filter(face => face.family.replace(/["']/g, '').endsWith(' Fallback'))
      .map(face => ({ name: `${face.family.replace(/["']/g, '')} ${face.weight}`, status: face.status }));
    const box = (family: string, s: (typeof list)[number]) => {
      const span = document.createElement('span');
      span.textContent = s.text;
      span.style.cssText = `position:absolute;left:0;top:0;white-space:nowrap;line-height:normal;font:${s.weight} ${s.size}px ${family}`;
      document.body.append(span);
      const r = span.getBoundingClientRect();
      span.remove();
      return { width: r.width, height: r.height };
    };
    const measure = (s: (typeof list)[number]) => {
      const web = box(`"${s.family}"`, s), fallback = box(`"${s.family} Fallback"`, s);
      return { name: `${s.family} ${s.weight} ${s.size}px "${s.text}"`, web, fallback, loaded: document.fonts.check(`${s.weight} ${s.size}px "${s.family}"`, s.text) };
    };
    return { rows: list.map(measure), faces };
  }, samples);
  expect(faces, 'the three fallback faces from src/styles/fonts.css').toHaveLength(3);
  const missing = faces.filter(face => face.status !== 'loaded');
  // The faces draw local Arial, Arial Bold and Arial Black; a machine without them falls through to the old fallback by
  // design, so there is nothing to measure. Every other status (unloaded, loading) is a failure, not a skip.
  test.skip(missing.length > 0 && missing.every(face => face.status === 'error'), `local fonts missing: ${missing.map(face => face.name).join(', ')}`);
  expect(missing, 'every fallback face loaded before measuring').toEqual([]);
  for (const row of rows) {
    expect(row.loaded, `${row.name}: web font loaded`).toBe(true);
    const dw = Math.abs(row.fallback.width - row.web.width), why = `${row.name}: width web ${row.web.width} fallback ${row.fallback.width}`;
    expect.soft(dw / row.web.width, why).toBeLessThanOrEqual(0.05);
    if (row.name.endsWith('"Credits"')) expect.soft(dw, why).toBeLessThanOrEqual(1);
    expect.soft(Math.abs(row.fallback.height - row.web.height), `${row.name}: line height web ${row.web.height} fallback ${row.fallback.height}`).toBeLessThanOrEqual(1);
  }
});

test('every production stack names the fallback face right after its web font', async ({ page }) => {
  await openVerifiedFrame(page, 'line-chart', 'readout');
  const { missing, checked } = await page.evaluate(() => {
    const out: string[] = [];
    let seen = 0;
    const walk = (rules: CSSRuleList) => {
      for (const rule of rules) {
        if ('cssRules' in rule) walk((rule as CSSGroupingRule).cssRules);   // @layer, @media and nested style rules
        if (rule instanceof CSSStyleRule) {
          const family = rule.style.getPropertyValue('font-family');
          if (!family) continue;
          const parts = family.split(',').map(p => p.trim().replace(/^["']|["']$/g, ''));
          parts.forEach((p, i) => {
            if (p !== 'Fredoka' && p !== 'Luckiest Guy') return;
            seen++;
            if (parts[i + 1] !== `${p} Fallback`) out.push(`${rule.selectorText}: ${family}`);
          });
        }
      }
    };
    for (const sheet of document.styleSheets) {
      // Only the production CSS: the catalog chrome and test scaffolding set their own stacks.
      if (!sheet.href?.includes('/src/styles/') && !(sheet.ownerNode as HTMLElement | null)?.dataset?.viteDevId?.includes('/src/styles/')) continue;
      walk(sheet.cssRules);
    }
    return { missing: out, checked: seen };
  });
  expect(checked, 'stacks read from the production CSS').toBeGreaterThan(50);
  expect(missing).toEqual([]);
});
