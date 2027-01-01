import { afterEach, expect, it, vi } from 'vitest';
import { createScoreFloor, mountGameOver, type GameOverPorts } from '../../../src/ui/screens/game-over';
import { stubDom } from '../../support/dom-stub';
import { stubDocument } from './fake-dom';

afterEach(() => vi.unstubAllGlobals());
function mount(phase: string, mode: GameOverPorts['session']['mode']) {
  const d = stubDom();
  type Btn = { id: string; className: string; click: () => void };
  // `built` lists the footer's buttons in DOM order (the Tab order): the footer's children, the left group expanded in place.
  const built: Btn[] = [];
  const left = { kids: [] as Btn[], append(b: Btn) { this.kids.push(b); } };
  const foot = { replaceChildren: vi.fn((...kids: unknown[]) => {
    built.length = 0;
    for (const k of kids) { if (k === left) built.push(...left.kids); else built.push(k as Btn); }
  }) };
  const score = { innerHTML: '', offsetTop: 40, offsetHeight: 34, offsetParent: { offsetTop: 220, offsetParent: null } }, title = { textContent: '', removeAttribute: vi.fn() };
  const parts: Record<string, unknown> = { '.board-foot': foot, '.go-score': score, '.go-stats': { innerHTML: '' }, '.go-note': { textContent: '', hidden: true }, '.board > .ptitle > h1': title, '.awards': { replaceChildren: vi.fn() } };
  Object.assign(d.get('gameover'), { querySelector: (sel: string) => parts[sel] ?? null });
  let created = 0;
  const rootVars = new Map<string, string>();
  const documentElement = { style: { setProperty: (k: string, v: string) => { rootVars.set(k, v); }, removeProperty: (k: string) => { rootVars.delete(k); } } };
  stubDocument({ ...(document as object), documentElement, addEventListener() {}, createElement: () => {
    if (created++ === 0) return left;   // the footer's left group comes first, then one element per button
    const l: Record<string, () => void> = {};
    return { id: '', type: '', textContent: '', className: '', setAttribute() {}, addEventListener: (n: string, f: () => void) => { l[n] = f; }, click: () => l.click!() };
  } });
  const actions = { newRound: vi.fn(), exitToMenu: vi.fn(), showTournament: vi.fn() };
  const ctx: GameOverPorts = { actions, query: { phase, features: { progression: false } as never,
    matchOverview: { participants: [{ name: 'Lena', color: '#f70', difficulty: null, skin: { id: 'bumps', parts: [] } }, { name: 'Tom', color: '#28f', difficulty: null, skin: { id: 'bumps', parts: [] } }], maxSets: 3, speedFactor: 1, custom: false, customRules: null, pointPlayed: true, points: [7, 5], sets: [0, 0] },
    matchScore: { sets: [2, 1], setScores: [[15, 12], [9, 15], [15, 13]], stats: { longest: 4, smashes: [3, 1], faults: [0, 1] }, result: { givenUp: false, giver: null, winner: 0 } } },
    session: { mode, lastAwards: [null, null] } };
  const screen = mountGameOver(ctx);
  screen.render();
  return { screen, list: foot, built, actions, score, title, left, rootVars, ctx };
}

it('stays hidden outside the over phase and builds no buttons', () => {
  const m = mount('play', 'bot');
  expect(m.screen.el.hidden).toBe(true);
  expect(m.list.replaceChildren).not.toHaveBeenCalled();
});
it('in the over phase offers new round and exit, each wired to its action', () => {
  const m = mount('over', 'bot');
  expect(m.screen.el.hidden).toBe(false);
  expect(m.built.map(b => b.id)).toEqual(['go-new', 'go-exit']);
  expect(m.built.map(b => b.className)).toEqual(['primary', '']);
  expect(m.title.textContent).toBe('Lena gewinnt!');
  expect(m.score.innerHTML).toContain('2 : 1');
  m.built[0]!.click();
  expect(m.actions.newRound).toHaveBeenCalledTimes(1);
  m.built[1]!.click();
  expect(m.actions.exitToMenu).toHaveBeenCalledTimes(1);
  expect(m.actions.showTournament).not.toHaveBeenCalled();
});
it('in a tournament only the plan button shows and it opens the tournament', () => {
  const m = mount('over', 'tournament');
  expect(m.built.map(b => b.id)).toEqual(['go-plan']);
  m.built[0]!.click();
  expect(m.actions.showTournament).toHaveBeenCalledTimes(1);
  expect(m.actions.newRound).not.toHaveBeenCalled(); expect(m.actions.exitToMenu).not.toHaveBeenCalled();
});
it('keeps Neue Runde as the first Tab stop: it comes first in the footer DOM, Exit is only placed left by CSS (AC-2)', () => {
  const m = mount('over', 'bot');
  const children = m.list.replaceChildren.mock.calls.at(-1) as unknown[];
  expect((children[0] as { id: string }).id).toBe('go-new');
  expect(children[1]).toBe(m.left);
});

it('starts toasts under the score while the board shows and releases the line when it hides (#2162 AC-3)', () => {
  const m = mount('over', 'bot');
  expect(m.rootVars.get('--result-score-end')).toBe('302px');
  (m.ctx.query as { phase: string }).phase = 'play';
  m.screen.render();
  expect(m.rootVars.has('--result-score-end')).toBe(false);
});

// #2647: the notice row under the score. `createScoreFloor` alone, on plain boxes: the board is 300 high at 100 in a host
// with 72 of top padding; the row adds its height to the board while the body does not scroll.
function noticeBoxes(roomAbove: number) {
  const rootVars = new Map<string, string>();
  const documentElement = { style: { setProperty: (k: string, v: string) => { rootVars.set(k, v); }, removeProperty: (k: string) => { rootVars.delete(k); } } };
  const stack = { hidden: false, offsetHeight: 0 };
  stubDocument({ documentElement, getElementById: (id: string) => id === 'toast' ? stack : null });
  vi.stubGlobal('window', { innerWidth: 390, innerHeight: 664 });
  vi.stubGlobal('getComputedStyle', () => ({ paddingTop: '72px' }));
  const host = { offsetTop: 0, clientTop: 0, offsetParent: null };
  const row = { hidden: true, style: { height: '' }, offsetTop: 60, offsetParent: null as unknown, parentElement: null as unknown, closest: () => board as unknown };
  const rowHeight = (): number => row.hidden ? 0 : parseFloat(row.style.height) || 0;
  // A board with a max height is clamped to it: the row's excess then scrolls in the body.
  const height = (): number => { const full = 300 + rowHeight(), max = parseFloat(board.style.maxHeight); return Number.isNaN(max) ? full : Math.min(full, max); };
  const board = { style: { maxHeight: '', translate: '' }, parentElement: host, offsetParent: host, clientTop: 4,
    get offsetHeight() { return height(); }, get offsetTop() { return 72 + roomAbove - (height() - 300) / 2; } };
  const body = { scrollTop: 0, offsetTop: 30, offsetParent: board, clientTop: 0, get scrollHeight() { return 200 + rowHeight(); } };
  row.offsetParent = board; row.parentElement = body;
  const score = { offsetTop: 40, offsetHeight: 34, offsetParent: { offsetTop: 220, offsetParent: null } };
  return { rootVars, stack, row, board, body, score: score as unknown as HTMLElement, rowEl: row as unknown as HTMLElement };
}

it('opens a row as tall as the notice and lifts the board, so its bottom edge stays (#2647)', () => {
  const m = noticeBoxes(100), floor = createScoreFloor();
  floor(m.score, m.rowEl);
  expect(m.row.hidden).toBe(true);
  expect(m.rootVars.get('--result-score-end')).toBe('302px');
  const bottom = m.board.offsetTop + m.board.offsetHeight;
  m.stack.offsetHeight = 52;
  floor(m.score, m.rowEl);
  expect(m.row.hidden).toBe(false);
  expect(m.row.style.height).toBe('60px');
  // The centred board grew by 60, half of it downward: the lift takes those 30 back.
  expect(m.board.style.translate).toBe('0 -30px');
  expect(m.board.offsetTop + m.board.offsetHeight - 30).toBe(bottom);
  // The toast starts at the row's top edge: board top (142) + board border (4) + row offset (60) - lift (30).
  expect(m.rootVars.get('--result-score-end')).toBe('176px');
  // An odd notice height gets one pixel more, so the lift is a whole number of pixels.
  m.stack.offsetHeight = 53;
  floor(m.score, m.rowEl);
  expect(m.row.style.height).toBe('62px');
  expect(m.board.style.translate).toBe('0 -31px');
  m.stack.offsetHeight = 0;
  floor(m.score, m.rowEl);
  expect(m.row.hidden).toBe(true);
  expect(m.row.style.height).toBe('');
  expect(m.board.style.translate).toBe('');
  expect(m.board.style.maxHeight).toBe('');
  expect(m.rootVars.get('--result-score-end')).toBe('302px');
});

it('keeps the board under the host top padding when the room above is short: the rest of the row scrolls (#2647)', () => {
  const m = noticeBoxes(10), floor = createScoreFloor();
  const bottom = m.board.offsetTop + m.board.offsetHeight;
  m.stack.offsetHeight = 52;
  floor(m.score, m.rowEl);
  // Room: 10 above the board. The board may grow to 310 (host padding to the old bottom edge), not to 360.
  expect(m.board.style.maxHeight).toBe('310px');
  expect(m.board.offsetHeight).toBe(310);
  expect(m.board.style.translate).toBe('0 -5px');
  expect(m.board.offsetTop + m.board.offsetHeight - 5).toBe(bottom);
  expect(m.board.offsetTop - 5).toBe(72);
});

it('moves the toast with the row while the body scrolls, down to the body top edge, and closes the row with the board (#2647)', () => {
  const m = noticeBoxes(100), floor = createScoreFloor();
  m.stack.offsetHeight = 52;
  floor(m.score, m.rowEl);
  m.body.scrollTop = 20;
  floor(m.score, m.rowEl);
  expect(m.rootVars.get('--result-score-end')).toBe('156px');
  m.body.scrollTop = 500;
  floor(m.score, m.rowEl);
  // Body top: board top (142) + board border (4) + body offset (30) - lift (30).
  expect(m.rootVars.get('--result-score-end')).toBe('146px');
  floor(null);
  expect(m.row.hidden).toBe(true);
  expect(m.board.style.translate).toBe('');
  expect(m.rootVars.has('--result-score-end')).toBe(false);
});
