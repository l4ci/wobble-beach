import { afterEach, expect, it, vi } from 'vitest';
import { setLang } from '../../../src/i18n';
import { overviewHtml, mountPause } from '../../../src/ui/screens/pause';
import type { UiContext } from '../../../src/ui/context';

function fixture(mode = '2p') {
  const nodes = new Map<string, { textContent: string; innerHTML: string; querySelectorAll(): never[]; addEventListener(event: string, fn: () => void): void; click(): void }>();
  let markup = '';
  const root = {
    querySelector: () => null,
    insertAdjacentHTML(_where: string, html: string) {
      markup = html;
      for (const [, id] of html.matchAll(/id="([^"]+)"/g)) {
        let handler = () => {};
        nodes.set(id, { textContent: '', innerHTML: '', querySelectorAll: () => [],
          addEventListener(_event, fn) { handler = fn; }, click() { handler(); } });
      }
    },
  };
  vi.stubGlobal('document', { getElementById: (id: string) => nodes.get(id) });
  const actions = { resumeGame: vi.fn(), showSettings: vi.fn(), toMainMenu: vi.fn(), online: { leave: vi.fn() } };
  const ctx = { session: { mode, pausedFrom: 'play' }, actions,
    query: { phase: 'paused', matchOverview: {
      participants: [{ name: '<Anna & Ben>', color: '#f00', difficulty: null }, { name: 'Long Bot', color: '#00f', difficulty: 2 }],
      maxSets: 5, speedFactor: 1.25, custom: true,
    } },
  } as unknown as UiContext;
  const screen = mountPause(root as unknown as HTMLElement, ctx);
  return { nodes, markup, screen, ctx, actions };
}
afterEach(() => vi.unstubAllGlobals());
it('lists Settings between Resume and the leave action and opens Settings', () => {
  const f = fixture();
  const order = [...f.markup.matchAll(/<button[^>]*id="([^"]+)"/g)].map(m => m[1]);
  expect(order).toEqual(['p-resume', 'p-settings', 'p-main']);
  f.nodes.get('p-settings')!.click();
  expect(f.actions.showSettings).toHaveBeenCalledOnce();
});
it('replaces setup with a read-only semantic overview', () => {
  const f = fixture();
  expect(f.markup).not.toContain('p-setup');
  f.screen.render();
  const html = f.nodes.get('p-overview')!.innerHTML;
  expect(html).toContain('&lt;Anna &amp; Ben&gt;');
  expect(html).toContain('vs');
  expect(html).toContain('Best of 5');
  expect(html).toContain('1.25×');
  expect(html).toContain('Schwer');
  expect(html).not.toMatch(/<(input|select|button|a)\b/);
});
it.each(['2p', 'bot', 'tournament', 'online'])('%s uses semantic resume/leave actions without hidden setup buttons', mode => {
  const f = fixture(mode);
  f.nodes.get('p-resume')!.click();
  expect(f.actions.resumeGame).toHaveBeenCalledOnce();
  expect(() => f.nodes.get('p-main')!.click()).not.toThrow();
  expect(f.actions.toMainMenu).toHaveBeenCalledOnce();
  expect(f.actions.online.leave).toHaveBeenCalledTimes(mode === 'online' ? 1 : 0);
});

it('translates facts each render without changing names or labelling Custom as Turbo', () => {
  const f = fixture();
  setLang('en');
  const html = overviewHtml(f.ctx.query.matchOverview);
  expect(html).toContain('Hard');
  expect(html).toContain('Custom');
  expect(html).not.toContain('Turbo');
  expect(html).toContain('Long Bot');
  setLang('de');
  expect(overviewHtml({ ...f.ctx.query.matchOverview, maxSets: 7 })).toContain('Best of 7');
});
