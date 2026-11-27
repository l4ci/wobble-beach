import type { GameMode } from '../../config/rules';
import type { MatchOverview, MatchScore, SessionQuery, SessionView, UiActions } from '../context';
import type { ScreenHandle } from './types';
import { insertBefore } from './types';
import { getLang, t } from '../../i18n';
import { esc } from '../dom';
import { boardHtml, setBoardTitle } from '../components/board';
import { createAwardPresenter } from '../components/award-presenter';
export { awardCards, barKeyframes, cardHtml, jumpOffset } from '../components/award-presenter';

export interface GameOverButton { id: string; label: string; primary: boolean }

/** Buttons am Spielende: Turnier führt nur zurück zum Spielplan, sonst neue Runde oder Hauptmenü. */
export function gameOverButtons(mode: GameMode): GameOverButton[] {
  if (mode === 'tournament') return [{ id: 'go-plan', label: t('screens.go.plan'), primary: true }];
  return [
    { id: 'go-new', label: t('screens.go.new'), primary: true },
    { id: 'go-exit', label: t('screens.go.exit'), primary: false },
  ];
}

/** Bot gegen Bot startet selbst neu, dort gibt es nichts zu bestätigen; online hat das Overlay `online-end`. */
export function gameOverVisible(phase: string, mode: GameMode): boolean {
  return phase === 'over' && mode !== 'bots' && mode !== 'online';
}

/** The side that won: the one with more sets (a local match ends only on a won set, `sim/rules.ts`). */
export function winnerSide(score: MatchScore): 0 | 1 {
  return score.sets[1] > score.sets[0] ? 1 : 0;
}

/** Ribbon text of the result board: the winner in one line ("Lena gewinnt!"); the canvas keeps its own `hud.gameWin`. */
export function winnerTitle(overview: MatchOverview, score: MatchScore): string {
  return t('screens.go.winner', { name: overview.participants[winnerSide(score)].name });
}

/** Visible set score under the ribbon: sets won, then each set's points. */
export function setScoreHtml(score: MatchScore): string {
  const list = score.setScores.map(([a, b]) => `${a}:${b}`).join(' · ');
  return `<span class="go-sets">${score.sets[0]} : ${score.sets[1]}</span><small>${esc(t('screens.go.setResults', { list }))}</small>`;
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

/** Overlay über dem Canvas; kein Router-Screen (das Menü bleibt zu, die Eingabe läuft weiter). */
export function mountGameOver(ctx: GameOverPorts): ScreenHandle {
  const el = insertBefore('help', 'gameover', HTML);
  const foot = el.querySelector<HTMLElement>('.board-foot')!, score = el.querySelector<HTMLElement>('.go-score')!;
  const stats = el.querySelector<HTMLElement>('.go-stats')!;
  const presentAwards = createAwardPresenter(el), board = el.querySelector<HTMLElement>('.board');
  const act: Record<string, () => void> = {
    'go-new': () => ctx.actions.newRound(),
    'go-exit': () => ctx.actions.exitToMenu(),
    'go-plan': () => ctx.actions.showTournament(),
  };
  let shownMode: GameMode | null = null, shownLang = getLang(), shownResult = '';
  const def = { id: 'gameover' as const, group: 'overlay' as const };
  return {
    el, def,
    /** Pro Frame aufgerufen: Sichtbarkeit aus Phase/Modus ableiten; Band, Satzstand und Buttons nur bei Änderung neu bauen. */
    render() {
      const { mode } = ctx.session, { phase } = ctx.query;
      const show = gameOverVisible(phase, mode);
      if (el.hidden === show) el.hidden = !show;
      if (!show) return;
      const overview = ctx.query.matchOverview, result = ctx.query.matchScore;
      presentAwards(ctx.session.lastAwards, ctx.query.features.progression, [overview.participants[0].color, overview.participants[1].color]);
      // One card (or none) fits the narrow board, two cards take the default width (mockup C).
      if (board) board.classList.toggle('narrow', !el.classList.contains('twoawards'));
      if (shownLang !== getLang()) { shownLang = getLang(); shownMode = null; shownResult = ''; }
      const key = JSON.stringify([overview.participants.map(p => p.name), result.sets, result.setScores, result.stats]);
      if (key !== shownResult) {
        shownResult = key;
        setBoardTitle(el, winnerTitle(overview, result));
        score.innerHTML = setScoreHtml(result);
        stats.innerHTML = statsHtml(result);
      }
      if (shownMode === mode) return;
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
    },
  };
}
