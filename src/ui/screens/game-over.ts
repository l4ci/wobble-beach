import type { GameMode } from '../../config/rules';
import type { SessionQuery, SessionView, UiActions, UiContext } from '../context';
import type { ScreenHandle } from './types';
import { insertBefore } from './types';
import { getLang, t } from '../../i18n';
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

const HTML = `<div id="gameover" hidden>
    <div class="awards"></div>
    <div class="plist"></div>
  </div>`;

/** The slice of `UiContext` this screen reads; wiring passes the full context. */
export interface GameOverPorts {
  actions: Pick<UiActions, 'exitToMenu' | 'newRound' | 'showTournament'>;
  query: Pick<SessionQuery, 'features' | 'phase'>;
  session: Pick<SessionView, 'mode' | 'lastAwards'>;
}

/** Overlay über dem Canvas; kein Router-Screen (das Menü bleibt zu, die Eingabe läuft weiter). */
export function mountGameOver(ctx: GameOverPorts): ScreenHandle {
  const el = insertBefore('help', 'gameover', HTML);
  const list = el.querySelector<HTMLElement>('.plist')!, presentAwards = createAwardPresenter(el);
  const act: Record<string, () => void> = {
    'go-new': () => ctx.actions.newRound(),
    'go-exit': () => ctx.actions.exitToMenu(),
    'go-plan': () => ctx.actions.showTournament(),
  };
  let shownMode: GameMode | null = null, shownLang = getLang();
  const def = { id: 'gameover' as const, group: 'overlay' as const };
  return {
    el, def,
    /** Pro Frame aufgerufen: Sichtbarkeit aus Phase/Modus ableiten, Buttons nur bei Moduswechsel neu bauen. */
    render() {
      const { mode } = ctx.session, { phase } = ctx.query;
      const show = gameOverVisible(phase, mode);
      if (el.hidden === show) el.hidden = !show;
      if (!show) return;
      presentAwards(ctx.session.lastAwards, ctx.query.features.progression);
      if (shownLang !== getLang()) { shownLang = getLang(); shownMode = null; }
      if (shownMode === mode) return;
      shownMode = mode;
      list.replaceChildren();
      for (const b of gameOverButtons(mode)) {
        const btn = document.createElement('button');
        btn.id = b.id; btn.textContent = b.label; btn.className = b.primary ? 'fly d1' : 'fly d2 dim';
        btn.addEventListener('click', act[b.id]);
        list.append(btn);
      }
    },
  };
}
