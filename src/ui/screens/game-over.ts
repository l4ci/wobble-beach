import { screenDef } from './defs';
import type { GameMode } from '../../config/rules';
import type { MatchOverview, MatchScore, SessionQuery, SessionView, UiActions } from '../context';
import type { ScreenHandle } from './types';
import { insertBefore } from './types';
import { getLang, t } from '../../i18n';
import { esc } from '../dom';
import { boardHtml, setBoardTitle } from '../components/board';
import { createAwardPresenter } from '../components/award-presenter';

export interface GameOverButton { id: string; label: string; primary: boolean }

/** Buttons at game over: a tournament only leads back to the bracket, else new round or main menu. */
export function gameOverButtons(mode: GameMode): GameOverButton[] {
  if (mode === 'tournament') return [{ id: 'go-plan', label: t('screens.go.plan'), primary: true }];
  return [
    { id: 'go-new', label: t('screens.go.new'), primary: true },
    { id: 'go-exit', label: t('screens.go.exit'), primary: false },
  ];
}

/** Bot vs bot restarts by itself, so there is nothing to confirm; online has the `online-end` overlay. */
export function gameOverVisible(phase: string, mode: GameMode): boolean {
  return phase === 'over' && mode !== 'bots' && mode !== 'online';
}

/** The side that won: the one with more sets (a local match ends only on a won set, `sim/rules.ts`), after a give-up the side that did not give up. */
export function winnerSide(score: MatchScore): 0 | 1 {
  return score.result.winner ?? (score.sets[1] > score.sets[0] ? 1 : 0);
}

/** Ribbon text of the result board: the winner in one line ("Lena gewinnt!"); the canvas keeps its own `hud.gameWin`. */
export function winnerTitle(overview: MatchOverview, score: MatchScore): string {
  return t('screens.go.winner', { name: overview.participants[winnerSide(score)].name });
}

/**
 * Ribbon of the board: the winner; after a give-up (#2410) "Given up" in a bot match (no winner is named), "Match ended early"
 * for two players on one device (nobody wins), the other player as the winner in a tournament.
 */
export function resultTitle(overview: MatchOverview, score: MatchScore, mode: GameMode): string {
  const r = score.result;
  if (!r.givenUp) return winnerTitle(overview, score);
  if (r.giver === null) return t('screens.go.endedEarly');
  return mode === 'tournament' ? winnerTitle(overview, score) : t('screens.go.givenUp');
}

/** The line under the ribbon after a give-up: in a tournament who gave up; empty otherwise. */
export function resultNote(overview: MatchOverview, score: MatchScore, mode: GameMode): string {
  const r = score.result;
  if (!r.givenUp) return '';
  return mode === 'tournament' && r.giver !== null ? t('screens.go.gaveUp', { name: overview.participants[r.giver].name }) : '';
}

/** Visible score under the ribbon: sets won, then each set's points; a one-set match shows its points large and no set line (#2162). */
export function setScoreHtml(score: MatchScore, maxSets: number): string {
  if (maxSets === 1 && score.setScores.length === 1) {
    const [a, b] = score.setScores[0]!;
    return `<span class="go-sets">${a} : ${b}</span>`;
  }
  const list = score.setScores.map(([a, b]) => `${a}:${b}`).join(' · ');
  return `<span class="go-sets">${score.sets[0]} : ${score.sets[1]}</span><small>${esc(t('screens.go.setResults', { list }))}</small>`;
}

/**
 * Toasts start under the result score, so a reward or quest note never covers it (#2162): one board publishes the line
 * (`--result-score-end`, read by `styles/toast.css`) while it shows and releases only the value it set.
 */
export function createScoreFloor(): (score: HTMLElement | null, row?: HTMLElement | null) => void {
  let shown = '', measured = '', lift = 0, open: { row: HTMLElement; board: HTMLElement | null } | null = null;
  const publish = (value: string): void => {
    if (value === shown) return;
    shown = value;
    if (value) document.documentElement.style.setProperty('--result-score-end', value);
    else document.documentElement.style.removeProperty('--result-score-end');
  };
  const closeRow = (): void => {
    if (!open) return;
    open.row.hidden = true; open.row.style.height = '';
    if (open.board) { open.board.style.maxHeight = ''; open.board.style.translate = ''; }
    open = null; measured = ''; lift = 0;
  };
  /**
   * The notice row (#2647): while a notice shows, `row` (first under the score) is as tall as the toast stack plus a gap, so
   * the notice covers no stats line and no reward card. A board with room grows upward by that row, so its footer and
   * buttons stay where they were; a board without room keeps its size and its body scrolls.
   */
  return (score, row = null) => {
    if (!score) { closeRow(); publish(''); return; }
    const need = row ? noticeHeight() : 0;
    if (!row || !(need > 0)) { closeRow(); publish(`${layoutBottom(score) + 8}px`); return; }
    const board = row.closest<HTMLElement>('.board'), body = row.parentElement;
    const key = (): string => `${need}|${window.innerWidth}|${window.innerHeight}|${body?.scrollHeight ?? 0}`;
    if (key() !== measured) {
      // Measure the board without the row, then with it: the difference in its bottom edge is what the row pushed down.
      row.hidden = true;
      if (board) { board.style.maxHeight = ''; board.style.translate = ''; }
      const host = board?.parentElement, roof = host ? parseFloat(getComputedStyle(host).paddingTop) || 0 : 0;
      const bottom = board ? board.offsetTop + board.offsetHeight : 0;
      // An even height: the centred board then grows by whole pixels on both sides and nothing lands on a half pixel.
      const height = need + NOTICE_GAP;
      row.style.height = `${height + height % 2}px`; row.hidden = false;
      if (board) {
        // Never taller than from the host's top padding to the old bottom edge: the rest of the row scrolls in the body.
        board.style.maxHeight = `${bottom - roof}px`;
        lift = Math.max(0, board.offsetTop + board.offsetHeight - bottom);
        board.style.translate = lift ? `0 ${-lift}px` : '';
      }
      open = { row, board }; measured = key();
    }
    // The toast is fixed: it follows the row while the body scrolls and stops at the body's top edge.
    const top = body ? Math.max(layoutTop(row) - body.scrollTop, layoutTop(body)) : layoutTop(row);
    publish(`${top - lift}px`);
  };
}

/** Free space under a notice on a result board, as under the score. */
const NOTICE_GAP = 8;

/** Height of the visible toast stack; 0 while it is empty or hidden. */
function noticeHeight(): number {
  const stack = document.getElementById('toast');
  return stack && !stack.hidden ? stack.offsetHeight : 0;
}

/** Bottom edge in the viewport from layout offsets: unlike `getBoundingClientRect`, it ignores the board's entrance transform. */
function layoutBottom(el: HTMLElement): number {
  let bottom = el.offsetHeight;
  for (let at: HTMLElement | null = el; at; at = at.offsetParent as HTMLElement | null) bottom += at.offsetTop;
  return bottom;
}

/** Top edge in the viewport from layout offsets, with the borders of the boxes it sits in (`offsetTop` starts inside them). */
function layoutTop(el: HTMLElement): number {
  let top = el.offsetTop;
  for (let at = el.offsetParent as HTMLElement | null; at; at = at.offsetParent as HTMLElement | null) top += at.offsetTop + (at.clientTop || 0);
  return top;
}

// The result board (#1204 T6, mockup section C): centred on the game overlay host, no X (no neutral "go back" exists),
// the winner in the ribbon, the set score, a reward card per side, the labelled buttons in the footer.
/**
 * The match stats line under the set score, in the texts the court paints today (`render/hud.ts`). The centred board covers
 * that area, so the line repeats them (orchestrator call, round 26, open for the maintainer's look): one element, one read.
 */
export function statsHtml(score: MatchScore): string {
  const { longest, smashes, faults } = score.stats;
  return `<span>${esc(t('hud.stats.longest', { n: longest }))}</span><span>${esc(t('hud.stats.smashFault', { a: smashes[0], b: smashes[1], c: faults[0], d: faults[1] }))}</span>`;
}

const HTML = boardHtml({
  id: 'gameover', titleKey: 'screens.go.winner',
  body: `<div class="go-score"></div>
      <div class="go-notice" hidden></div>
      <p class="go-note" hidden></p>
      <p class="go-stats"></p>
      <div class="awards"></div>`,
  foot: '',
});

/** The slice of `UiContext` this screen reads; wiring passes the full context. */
export interface GameOverPorts {
  actions: Pick<UiActions, 'exitToMenu' | 'newRound' | 'showTournament'>;
  query: Pick<SessionQuery, 'features' | 'matchOverview' | 'matchScore' | 'phase'>;
  session: Pick<SessionView, 'mode' | 'lastAwards'>;
}

/** Overlay above the canvas; not a router screen (the menu stays closed, input keeps running). */
export function mountGameOver(ctx: GameOverPorts): ScreenHandle {
  const el = insertBefore('help', 'gameover', HTML);
  const foot = el.querySelector<HTMLElement>('.board-foot')!, score = el.querySelector<HTMLElement>('.go-score')!;
  const stats = el.querySelector<HTMLElement>('.go-stats')!, note = el.querySelector<HTMLElement>('.go-note')!;
  const presentAwards = createAwardPresenter(el), board = el.querySelector<HTMLElement>('.board');
  const scoreFloor = createScoreFloor(), noticeRow = el.querySelector<HTMLElement>('.go-notice');
  const act: Record<string, () => void> = {
    'go-new': () => ctx.actions.newRound(),
    'go-exit': () => ctx.actions.exitToMenu(),
    'go-plan': () => ctx.actions.showTournament(),
  };
  let shownMode: GameMode | null = null, shownLang = getLang(), shownResult = '';
  // Match the online end board (#1661): only keyboard input moves focus automatically; the toolbar joins the Tab ring.
  let keyboardInput = false, opener: HTMLElement | null = null;
  document.addEventListener('pointerdown', () => { keyboardInput = false; }, true);
  document.addEventListener('keydown', () => { keyboardInput = true; }, true);
  const usable = (b: HTMLButtonElement): boolean => !b.disabled && !b.closest('[hidden], [inert]') && b.getClientRects().length > 0;
  const actions = (): HTMLButtonElement[] => [...el.querySelectorAll<HTMLButtonElement>('button')].filter(usable);
  const ring = (): HTMLButtonElement[] => [...actions(), ...[...document.querySelectorAll<HTMLButtonElement>('#app-controls button')].filter(usable)];
  const coveredByLayer = (): boolean => !!document.querySelector('#menu:not(.hidden), [role="dialog"][aria-modal="true"]:not([hidden])');
  const focusIn = (target: HTMLElement | undefined): void => target?.focus({ preventScroll: true });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Tab' || el.hidden || coveredByLayer()) return;
    const list = ring(); if (!list.length) return;
    const active = document.activeElement, at = list.indexOf(active as HTMLButtonElement);
    if (at < 0 && active && active !== document.body && active !== document.documentElement) return;
    e.preventDefault();
    focusIn(at < 0 ? list[e.shiftKey ? list.length - 1 : 0] : list[(at + (e.shiftKey ? -1 : 1) + list.length) % list.length]);
  });
  function close(holding: boolean): void {
    el.hidden = true;
    const back = opener; opener = null;
    if (!holding) return;
    if (back?.isConnected && !back.closest('[hidden], [inert]') && back.getClientRects().length) focusIn(back);
    else (document.activeElement as HTMLElement | null)?.blur();
  }
  const def = screenDef('gameover');
  return {
    el, def,
    /** Called per frame: derive visibility from phase/mode; rebuild ribbon, set score and buttons only on change. */
    render() {
      const { mode } = ctx.session, { phase } = ctx.query;
      const show = gameOverVisible(phase, mode);
      const focused = document.activeElement as HTMLElement | null;
      const opening = el.hidden && show, holding = !el.hidden && !!focused && el.contains(focused);
      if (!show) { scoreFloor(null); if (!el.hidden) close(holding); return; }
      if (opening) { opener = focused && focused !== document.body ? focused : null; el.hidden = false; }
      const overview = ctx.query.matchOverview, result = ctx.query.matchScore;
      presentAwards(ctx.session.lastAwards, ctx.query.features.progression, [overview.participants[0].color, overview.participants[1].color]);
      // One card (or none) fits the narrow board, two cards take the default width (mockup C).
      if (board) board.classList.toggle('narrow', !el.classList.contains('twoawards'));
      if (shownLang !== getLang()) { shownLang = getLang(); shownMode = null; shownResult = ''; }
      const key = JSON.stringify([overview.participants.map(p => p.name), overview.maxSets, result.sets, result.setScores, result.stats, result.result, mode]);
      if (key !== shownResult) {
        shownResult = key;
        setBoardTitle(el, resultTitle(overview, result, mode));
        const line = resultNote(overview, result, mode);
        note.textContent = line; note.hidden = line === '';
        score.innerHTML = setScoreHtml(result, overview.maxSets);
        stats.innerHTML = statsHtml(result);
      }
      scoreFloor(score, noticeRow);
      if (shownMode !== mode) {
        shownMode = mode;
        // Labelled buttons in the footer row. The DOM keeps today's order, so the first Tab stop stays the primary button;
        // CSS (`order`) places the secondary group on the left, the primary one on the right.
        const left = document.createElement('div'), primary: HTMLButtonElement[] = [];
        left.className = 'left';
        for (const b of gameOverButtons(mode)) {
          const btn = document.createElement('button');
          btn.id = b.id; btn.type = 'button'; btn.textContent = b.label; btn.className = b.primary ? 'primary' : ''; // standard footer size, as on the pause board (#1578)
          btn.addEventListener('click', act[b.id]);
          if (b.primary) primary.push(btn); else left.append(btn);
        }
        foot.replaceChildren(...primary, left);
      }
      const active = document.activeElement as HTMLButtonElement | null;
      if ((opening && keyboardInput) || (holding && (!active || !el.contains(active) || active.disabled || active.closest('[hidden]')))) focusIn(actions()[0]);
    },
  };
}
