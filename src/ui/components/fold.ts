import type { TextKey } from '../../i18n';
import { t } from '../../i18n';
import { $ } from '../dom';

/**
 * A folded card (#3260): a title and one line that says what is inside; the rows stay away until the player asks. The Alerts tab
 * folds its groups with it, the Account window its two actions that end something.
 */
export const foldHtml = (id: string, title: TextKey, sub: TextKey, body: string): string =>
  `<div class="fold-card" id="${id}"><button type="button" class="menu-card fold-head" id="${id}-head" aria-expanded="false" aria-controls="${id}-body">`
  + `<span class="fold-text"><span class="fold-title" data-i18n="${title}"></span><small id="${id}-sub" data-sub="${sub}"></small></span>`
  + '<svg class="fold-mark" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6 9l6 6 6-6"/></svg></button>'
  + `<div class="fold-body" id="${id}-body" hidden>${body}</div></div>`;

export interface FoldOptions {
  /** A step is under way inside: the fold opens by itself and then stays as if the player had opened it. */
  due?: boolean;
  /** No title line: the content stands open (a guest who has to finish a deletion). */
  bare?: boolean;
  /** What a step inside says; while the fold is closed it stands in place of the line about the content. */
  note?: string | null;
}

export interface FoldHandle {
  render(options?: FoldOptions): void;
  /** The next drawing starts closed again. */
  reset(): void;
}

export function mountFold(id: string, sub: TextKey): FoldHandle {
  const head = $<HTMLButtonElement>(`${id}-head`), body = $(`${id}-body`), line = $(`${id}-sub`);
  let chosen: boolean | null = null, last: FoldOptions = {};
  function render(options: FoldOptions = last): void {
    last = options;
    if (options.due) chosen ??= true;
    const open = !!options.bare || !!chosen;
    head.hidden = !!options.bare;
    head.setAttribute('aria-expanded', String(open));
    body.hidden = !open;
    const note = open ? null : options.note, text = note ?? t(sub);
    if (line.textContent !== text) line.textContent = text;
    line.classList.toggle('fold-note', !!note);
  }
  head.addEventListener('click', () => { chosen = body.hidden; render(); });
  return { render, reset() { chosen = null; last = {}; render(); } };
}
