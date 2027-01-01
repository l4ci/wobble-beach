import { describe, expect, it, vi } from 'vitest';
import { resultBodyHtml } from '../../../src/ui/components/result-board';
import { boardHtml, setBoardTitle } from '../../../src/ui/components/board';
import { installTextFit } from '../../../src/ui/components/text-fit';

vi.mock('../../../src/ui/components/text-fit', () => ({ installTextFit: vi.fn() }));

// #1204: the overlay host carries the same board as a menu card: ribbon, body, X only where a neutral "go back" exists, footer.
describe('board on the overlay host', () => {
  it('renders a hidden host with the ribbon, the body, the X and the footer in focus order', () => {
    const html = boardHtml({ id: 'm-x', titleKey: 'menu.pause.title', close: { id: 'x-close', labelKey: 'menu.pause.resume' }, body: '<p id="b"></p>', foot: '<button id="f"></button>', size: 'narrow' });
    expect(html).toMatch(/^<div id="m-x" class="board-host" hidden>\s*<section class="board narrow" role="dialog" aria-labelledby="m-x-title">/);
    expect(html).toContain('<div class="ptitle"><h1 id="m-x-title" data-i18n="menu.pause.title" data-fit></h1></div>');
    const order = ['<div class="board-body"><p id="b"></p></div>', '<button id="x-close" class="pclose" type="button"><span class="x-label" data-i18n="menu.pause.resume"></span></button>', '<div class="actions board-foot"><button id="f"></button></div>'].map(part => html.indexOf(part));
    expect(order.every(i => i > 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });
  it('has no X and no footer unless asked, and the default width', () => {
    const html = boardHtml({ id: 'm-y', titleKey: 'menu.pause.title', body: '' });
    expect(html).not.toContain('pclose');
    expect(html).not.toContain('board-foot');
    expect(html).toContain('<section class="board" role="dialog"');
  });
  it('renders a native modal host for a one-time decision: the dialog labels itself and owns focus trap and Escape (#1721)', () => {
    const html = boardHtml({ id: 'm-z', titleKey: 'screens.fullscreen.title', body: '<p id="b"></p>', foot: '<button id="f"></button>', size: 'narrow', modal: true });
    expect(html).toMatch(/^<dialog id="m-z" class="board-host" aria-labelledby="m-z-title">\s*<section class="board narrow">/);
    expect(html).not.toContain('hidden');
    expect(html).not.toContain('role="dialog"');
    expect(html).toMatch(/<\/section>\s*<\/dialog>$/);
  });
  it('takes a title text per render: the setter writes the ribbon and drops the static key so a language pass keeps it (T6, T8, T11)', () => {
    const h1 = { textContent: '', removed: [] as string[], removeAttribute(name: string) { this.removed.push(name); } };
    const host = { querySelector: (sel: string) => (sel === '.board > .ptitle > h1' ? h1 : null) } as unknown as HTMLElement;
    setBoardTitle(host, 'Lena gewinnt!');
    expect(h1.textContent).toBe('Lena gewinnt!');
    expect(h1.removed).toEqual(['data-i18n']);
  });
  it('fits a board from its first written title on, once per board (#3159)', () => {
    vi.stubGlobal('ResizeObserver', class {});
    const h1 = { textContent: '', removeAttribute() {} };
    const host = { querySelector: () => h1 } as unknown as HTMLElement;
    setBoardTitle(host, 'a'); setBoardTitle(host, 'b');
    expect(installTextFit).toHaveBeenCalledExactlyOnceWith(host);
    vi.unstubAllGlobals();
  });
});

describe('result body', () => {
  it('reads picture, score, notice, rewards, folded facts; the figures are hidden from assistive technology (#2809, #3259)', () => {
    const html = resultBodyHtml({ before: '<i id="b"></i>', notes: '<i id="n"></i>', after: '<i id="a"></i>' });
    expect(html).toContain('<div class="board-figures" aria-hidden="true"><canvas class="board-figure"></canvas><canvas class="board-figure"></canvas></div>');
    const order = ['go-stage', 'id="b"', 'go-score', 'go-notice', 'id="n"', 'class="awards"', 'go-facts-toggle', 'id="a"'].map(s => html.indexOf(s));
    expect(order.every(at => at >= 0)).toBe(true);
    expect(order).toEqual([...order].sort((x, y) => x - y));
    expect(html).toContain('aria-expanded="false"');
  });
});
