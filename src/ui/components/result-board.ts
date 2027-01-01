import { beachPicture } from './beach-picture';

/** The two wobbles on the beach (#2809, #3259): side 0 left and side 1 right, as in the score line. `createResultFigures` draws and places them. */
const FIGURES = '<div class="board-figures" aria-hidden="true"><canvas class="board-figure"></canvas><canvas class="board-figure"></canvas></div>';

/**
 * The body of the end of a match, offline and online (#3259), read from top to bottom: the picture, the score, the reward,
 * the folded match facts. `notes` stands between the score and the rewards, `before` above the score and `after` behind the rewards.
 * The notice row stays first under the score (`createScoreFloor`).
 */
export function resultBodyHtml({ before = '', notes = '', after = '', hidden = false }: { before?: string; notes?: string; after?: string; hidden?: boolean }): string {
  const off = hidden ? ' hidden' : '';
  return `${beachPicture({ frame: 'wide', sky: 'local', className: 'go-stage', content: FIGURES })}
      ${before}
      <div class="go-score"${off}></div>
      <div class="go-notice" hidden></div>
      ${notes}
      <div class="awards"></div>
      ${after}
      <div class="go-facts"${off}><button type="button" class="go-facts-toggle" aria-expanded="false" data-i18n="screens.go.facts"></button><p class="go-stats" hidden></p></div>`;
}

/** The fold of the match facts. Returns the reset for a new result: closed, and gone when there are no facts. */
export function bindMatchFacts(host: HTMLElement): (html: string) => void {
  const box = host.querySelector<HTMLElement>('.go-facts'), toggle = host.querySelector<HTMLElement>('.go-facts-toggle');
  const stats = host.querySelector<HTMLElement>('.go-stats')!;
  const open = (value: boolean): void => { stats.hidden = !value; toggle?.setAttribute?.('aria-expanded', String(value)); };
  toggle?.addEventListener?.('click', () => open(stats.hidden));
  return html => {
    stats.innerHTML = html;
    if (box) box.hidden = !html;
    open(false);
  };
}
