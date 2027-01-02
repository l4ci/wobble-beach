import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { givesWayCss, HOME_THINGS, mayCome, needsRoomBeside } from '../../../src/ui/home-arrangement';

const text = (path: string) => readFileSync(new URL(`../../../src/${path}`, import.meta.url), 'utf8');
afterEach(() => { vi.unstubAllGlobals(); });

/** The ids and classes of the elements directly in the home screen and in its row, as the markup in main-menu.ts has them. */
function parts(): string[][] {
  const source = text('ui/screens/main-menu.ts'), sign = /const SIGN_HTML = `([\s\S]*?)`;/.exec(source)![1]!;
  const html = source.slice(source.indexOf('<div id="m-step1" hidden>'), source.indexOf('</div>`;', source.indexOf('<div id="m-step1" hidden>'))).replace('${SIGN_HTML}', sign).replace(/\$\{[^}]*\}/g, '');
  const open: string[] = [], found: string[][] = [];
  for (const [, close, tag, attributes] of html.matchAll(/<(\/?)([a-z]\w*)([^>]*)>/g)) {
    if (close) { open.pop(); continue; }
    const names = [...attributes!.matchAll(/\b(?:id|class)="([^"]*)"/g)].flatMap(([whole, value]) => value!.split(' ').map(name => (whole.startsWith('id') ? '#' : '.') + name));
    if (open.length === 1 || open.at(-1)?.includes('.home-quick')) found.push(names);
    if (!['img', 'input', 'br'].includes(tag!) && !attributes!.endsWith('/')) open.push(names.join(' ') || tag!);
  }
  return found;
}

describe('what gives way on the home screen (#3294)', () => {
  it('every part of the home screen and of its row has a line in the table', () => {
    const known = Object.values(HOME_THINGS).map(({ at }) => at.split(' ').at(-1)!), all = parts();
    expect(all.length, 'the markup was read').toBeGreaterThanOrEqual(9);
    expect(all.filter(names => !names.includes('.sr-only') && !names.some(name => known.includes(name))), 'add a line to HOME_THINGS: what does the new thing give way to?').toEqual([]);
  });
  it('home-gives-way.css is the table (regenerate with pnpm gen:home-css)', () => {
    expect(text('styles/screens/home-gives-way.css')).toBe(givesWayCss());
  });
  it('no other style sheet hides something for a thing on the home screen', () => {
    const sheets = readdirSync(new URL('../../../src/styles', import.meta.url), { recursive: true, encoding: 'utf8' }).filter(f => f.endsWith('.css') && !f.endsWith('home-gives-way.css'));
    const because = /\.has-sign|\.covered|:has\([^{]*(?:\.ra-|\.open-match|#m-account-nudge|\.week-flag|#m-week|\.weekend-bonus|#m-figure|#m-sign)/;
    const found = sheets.flatMap(f => [...text(`styles/${f}`).replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, selector, body]) => because.test(selector!) && /display:none|visibility:hidden/.test(body!)).map(([rule]) => `${f}: ${rule.trim()}`));
    expect(found, 'the table in ui/home-arrangement.ts decides this').toEqual([]);
  });
  it('the rating card waits for the PLAY panel and the notice of a match in progress', () => {
    let standing = '';
    vi.stubGlobal('document', { querySelector: (q: string) => standing && q.includes(standing) ? {} : null });
    expect(mayCome('ratingCard')).toBe(true);
    for (standing of ['.covered', '.open-match']) expect(mayCome('ratingCard'), standing).toBe(false);
    expect([mayCome('hint'), mayCome('flag')], 'the hint waits for the panel alone, the flag for nothing').toEqual([true, true]);
  });
  it('the signpost keeps clear of everything around it but the account hint', () => {
    expect(needsRoomBeside('sign')).toEqual(['#m-step1 .home-top', '#m-step1 .week-flags', '#m-step1 > .open-match', '#m-step1 .home-quick', '#m-step1 .home-nav', '#m-purist']);
  });
});
