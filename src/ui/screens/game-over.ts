import type { GameMode } from '../../config/rules';
import type { UiContext } from '../context';
import type { ScreenHandle } from './types';
import { insertBefore } from './types';

export interface GameOverButton { id: string; label: string; primary: boolean }

/** Buttons am Spielende: Turnier führt nur zurück zum Spielplan, sonst neue Runde oder Hauptmenü. */
export function gameOverButtons(mode: GameMode): GameOverButton[] {
  if (mode === 'tournament') return [{ id: 'go-plan', label: 'Zum Spielplan', primary: true }];
  return [
    { id: 'go-new', label: 'Neue Runde', primary: true },
    { id: 'go-exit', label: 'Exit', primary: false },
  ];
}

/** Bot gegen Bot startet selbst neu, dort gibt es nichts zu bestätigen. */
export function gameOverVisible(phase: string, mode: GameMode): boolean {
  return phase === 'over' && mode !== 'bots';
}

const HTML = `<div id="gameover" hidden>
    <div class="plist"></div>
  </div>`;

/** Overlay über dem Canvas; kein Router-Screen (das Menü bleibt zu, die Eingabe läuft weiter). */
export function mountGameOver(ctx: UiContext): ScreenHandle {
  const el = insertBefore('help', 'gameover', HTML);
  const list = el.querySelector<HTMLElement>('.plist')!;
  const act: Record<string, () => void> = {
    'go-new': () => ctx.actions.newRound(),
    'go-exit': () => ctx.actions.exitToMenu(),
    'go-plan': () => ctx.actions.showTournament(),
  };
  let shownMode: GameMode | null = null;
  const def = { id: 'gameover', group: 'overlay' as const };
  return {
    el, def,
    /** Pro Frame aufgerufen: Sichtbarkeit aus Phase/Modus ableiten, Buttons nur bei Moduswechsel neu bauen. */
    render() {
      const { mode } = ctx.session, { phase } = ctx.query;
      const show = gameOverVisible(phase, mode);
      if (el.hidden === show) el.hidden = !show;
      if (!show || shownMode === mode) return;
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
