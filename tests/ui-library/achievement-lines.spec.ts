import { expect, test } from '../support/test';
import { openVerifiedFrame } from './verified-frame';

for (const locale of ['en', 'de']) for (const width of [320, 360, 390]) {
  for (const surface of ['achievements', 'profile']) {
    test(`progress line wrapping: ${surface} ${locale} ${width}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await openVerifiedFrame(page, surface === 'profile' ? 'own-profile' : 'stats-achievements', surface === 'profile' ? 'public' : 'achievements', 'noon', { locale });
      // The detail line is behind a press on its row (#3255): open every one to measure it.
      await page.locator('.ach-more').evaluateAll(els => { for (const el of els) (el as HTMLElement).hidden = false; });
      const facts = await page.locator(surface === 'profile' ? '.me-xp span' : '.achr small').evaluateAll(elements => elements.map(el => {
        const chars: { text: string; top: number; index: number }[] = [];
        let text = '', clippedText = false;
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) {
          const node = walker.currentNode;
          if (node.parentElement?.closest('.sr-only')) continue;
          for (let i = 0; i < (node.textContent?.length ?? 0); i++) {
            const range = document.createRange(); range.setStart(node, i); range.setEnd(node, i + 1);
            const box = range.getBoundingClientRect();
            const char = node.textContent![i]!, index = text.length; text += char;
            // A separator remains in the accessible text when overflow clips it at a wrap.
            let clipped = false;
            for (let parent = node.parentElement; parent && parent !== el; parent = parent.parentElement) {
              if (getComputedStyle(parent).overflowX === 'hidden') {
                const clip = parent.getBoundingClientRect();
                if (box.left < clip.left - 0.5 || box.right > clip.right + 0.5) clipped = true;
              }
            }
            if (clipped && char.trim() && !node.parentElement?.closest('.line-sep')) clippedText = true;
            if (box.width && !clipped) chars.push({ text: char, top: Math.round(box.top), index });
          }
        }
        const lines = [...new Set(chars.map(c => c.top))].map(top => chars.filter(c => c.top === top).map(c => c.text).join('').trim()).filter(Boolean);
        const arrow = text.indexOf('→'), dot = text.indexOf('·', arrow < 0 ? 0 : arrow);
        const tier = arrow < 0 ? [] : chars.filter(c => c.index > arrow && (dot < 0 || c.index < dot) && c.text.trim());
        const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d')!;
        const css = getComputedStyle(el);
        ctx.font = `${css.fontWeight} ${css.fontSize} ${css.fontFamily}`;
        const tierFits = ctx.measureText(text.slice(arrow + 1, dot < 0 ? undefined : dot).trim()).width <= el.clientWidth;
        const reward = arrow < 0 && dot >= 0 ? chars.filter(c => c.index > dot && c.text.trim()) : [];
        const rewardFits = ctx.measureText(text.slice(dot + 1).trim()).width <= el.clientWidth;
        // In a two-line description, the break belongs before the tier; narrow rows may need more lines.
        const badBreak = arrow >= 0 && lines.length === 2 && chars.filter(c => c.index >= arrow && c.text.trim()).some(c => c.top !== chars.at(-1)!.top);
        const coin = el.querySelector('.ach-gold .gold-icon')?.getBoundingClientRect();
        const amount = el.querySelector('.ach-gold > span[aria-hidden]')?.getBoundingClientRect();
        return { text, lines, badDot: lines.some(line => line.startsWith('·') || line.endsWith('·')), badBreak,
          splitTier: tierFits && new Set(tier.map(c => c.top)).size > 1,
          splitReward: rewardFits && new Set(reward.map(c => c.top)).size > 1,
          splitCoin: !!coin && !!amount && Math.abs(coin.top - amount.top) > 5,
          overflow: clippedText || el.scrollWidth > el.clientWidth + 1 };
      }));
      console.log(JSON.stringify({ surface, locale, width, rows: facts.length, badDots: facts.filter(f => f.badDot).length, splitTiers: facts.filter(f => f.splitTier).length, badBreaks: facts.filter(f => f.badBreak).length, splitCoins: facts.filter(f => f.splitCoin).length, splitRewards: facts.filter(f => f.splitReward).length, overflows: facts.filter(f => f.overflow).length }));
      await page.screenshot({ path: test.info().outputPath('progress-lines.png') });
      expect(facts.length).toBeGreaterThan(0);
      expect(facts.filter(f => !f.lines.length)).toEqual([]);
      expect(facts.filter(f => f.badDot || f.badBreak || f.splitTier || f.splitReward || f.splitCoin || f.overflow)).toEqual([]);
    });
  }
}
