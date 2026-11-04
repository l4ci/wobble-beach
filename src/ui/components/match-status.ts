import { t } from '../../i18n';

export interface MatchStatusView {
  identity: number;
  active: boolean;
  maxSets: number;
  score: readonly [number, number];
  sets: readonly [number, number];
  setScores: readonly (readonly [number, number])[];
  names: readonly [string, string];
}

let sequence = 0;
const visuallyHidden = 'position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);clip-path:inset(50%);white-space:nowrap;border:0;';

/** Call only with confirmed results; player numbers always identify canonical participants. */
export function mountMatchStatus(canvas: HTMLCanvasElement, read: () => MatchStatusView): { render(): void } {
  const description = document.createElement('div');
  description.id = `match-status-${++sequence}`;
  const live = document.createElement('div');
  live.setAttribute('role', 'status');
  live.setAttribute('aria-live', 'polite');
  live.setAttribute('aria-atomic', 'true');
  description.style.cssText = live.style.cssText = visuallyHidden;
  canvas.after(description, live);
  const describedBy = canvas.getAttribute('aria-describedby');
  canvas.setAttribute('aria-describedby', [describedBy, description.id].filter(Boolean).join(' '));

  const initial = read();
  let identity = initial.identity;
  // Mounting during an existing match must not announce its past results.
  let announced = initial.setScores.length;
  const write = (element: HTMLElement, value: string) => {
    // Even writing the same live text can trigger another screen-reader announcement.
    if (element.textContent !== value) element.textContent = value;
  };

  function render(): void {
    const view = read();
    if (identity !== view.identity) {
      identity = view.identity;
      announced = 0;
      write(live, '');
    }
    description.hidden = live.hidden = !view.active;
    if (!view.active) {
      announced = Math.max(announced, view.setScores.length);
      write(description, ''); write(live, '');
      return;
    }

    const players = { a: view.names[0], b: view.names[1] };
    const parts = [
      view.maxSets === 1 ? t('matchStatus.single') : t('matchStatus.format', { n: view.maxSets }),
      t('matchStatus.score', { ...players, x: view.score[0], y: view.score[1] }),
      t('matchStatus.sets', { ...players, x: view.sets[0], y: view.sets[1] }),
    ];
    const announcements: string[] = [];
    let completed = 0;
    view.setScores.slice(0, view.maxSets).forEach((score, index) => {
      if (score[0] === score[1]) return;
      const winner = score[0] > score[1] ? 0 : 1;
      const params = { n: index + 1, player: winner + 1, name: view.names[winner], winner: score[winner], loser: score[1 - winner] };
      parts.push(t('matchStatus.history', params));
      completed++;
      if (index >= announced) announcements.push(t('matchStatus.complete', params));
    });
    const unplayed = Math.max(0, view.maxSets - completed);
    parts.push(t(unplayed === 1 ? 'matchStatus.unplayed.one' : 'matchStatus.unplayed.many', { n: unplayed }));
    write(description, parts.join(' '));
    if (announcements.length) write(live, announcements.join(' '));
    // A rollback/reconnect cannot move this watermark backwards within a match.
    announced = Math.max(announced, view.setScores.length);
  }
  render();
  return { render };
}
