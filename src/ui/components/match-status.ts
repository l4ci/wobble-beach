import { getLang, t } from '../../i18n';

export interface MatchStatusView {
  identity: number;
  active: boolean;
  maxSets: number;
  score: readonly [number, number];
  sets: readonly [number, number];
  setScores: readonly (readonly [number, number])[];
  names: readonly [string, string];
  /** Side that serves next (the winner of the last point). */
  server: 0 | 1;
  /** The match has ended. */
  over: boolean;
  /** Sides one point from winning the match (#2527); read with the point announcement. */
  matchPoint: readonly (0 | 1)[];
}

let sequence = 0;
const visuallyHidden = 'position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);clip-path:inset(50%);white-space:nowrap;border:0;';

/** Call only with confirmed results; player numbers always identify canonical participants. */
export function mountMatchStatus(canvas: HTMLCanvasElement, read: () => MatchStatusView): { render(): void } {
  canvas.setAttribute('role', 'img');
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
  // Points and the match end are announced once per change; mounting or reconnecting never replays them.
  let lastScore: [number, number] = [initial.score[0], initial.score[1]], lastSets: [number, number] = [initial.sets[0], initial.sets[1]], overAnnounced = initial.over;
  const write = (element: HTMLElement, value: string) => {
    // Even writing the same live text can trigger another screen-reader announcement.
    if (element.textContent !== value) element.textContent = value;
  };

  // Everything the text depends on; an unchanged key means the previous render already wrote the same text.
  let lastKey = '';
  const keyOf = (view: MatchStatusView): string => JSON.stringify([
    getLang(), view.identity, view.active, view.maxSets, view.server, view.over, view.score, view.sets, view.names, view.setScores, view.matchPoint,
  ]);

  function render(): void {
    const view = read();
    const key = keyOf(view);
    if (key === lastKey) return;
    lastKey = key;
    const label = t('matchStatus.canvas');
    if (canvas.getAttribute('aria-label') !== label) canvas.setAttribute('aria-label', label);
    const previousScore = lastScore, previousSets = lastSets;
    lastScore = [view.score[0], view.score[1]]; lastSets = [view.sets[0], view.sets[1]];
    if (identity !== view.identity) {
      identity = view.identity;
      announced = 0;
      overAnnounced = false;
      write(live, '');
    }
    description.hidden = live.hidden = !view.active;
    if (!view.active) {
      announced = Math.max(announced, view.setScores.length);
      overAnnounced = overAnnounced || view.over;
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
    // One announcement per point; a set-winning point is covered by the set announcement above.
    const gained = view.score[0] > previousScore[0] ? 0 : view.score[1] > previousScore[1] ? 1 : null;
    const sameSets = view.sets[0] === previousSets[0] && view.sets[1] === previousSets[1];
    if (gained !== null && sameSets && !view.over) {
      announcements.push(t('matchStatus.point', {
        player: gained + 1, name: view.names[gained], x: view.score[0], y: view.score[1],
        server: view.server + 1, servername: view.names[view.server],
      }));
      const mp = view.matchPoint;
      if (mp.length > 1) announcements.push(t('matchStatus.matchPointBoth'));
      else if (mp.length === 1) announcements.push(t('matchStatus.matchPoint', { player: mp[0]! + 1, name: view.names[mp[0]!] }));
    }
    if (view.over && !overAnnounced && view.sets[0] !== view.sets[1]) {
      const winner = view.sets[0] > view.sets[1] ? 0 : 1;
      announcements.push(t('matchStatus.over', { player: winner + 1, name: view.names[winner], x: view.sets[winner], y: view.sets[1 - winner] }));
    }
    overAnnounced = overAnnounced || view.over;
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
