import type { TextKey } from '../../i18n';
import { closeButton } from './close-button';

/** Optional corner X: the screen's registered back button (`backButton` in config/screens.ts), never a local handler. */
export interface BoardClose { id: string; labelKey: TextKey }

export interface BoardOptions {
  /** Id of the host element; the router shows and hides it. */
  id: string;
  /** Ribbon title. */
  titleKey: TextKey;
  /** Only where a neutral "go back" exists (#1204): the pause has one, the result, bracket and online end do not. */
  close?: BoardClose;
  /** Inner markup of the scrolling body. */
  body: string;
  /** Inner markup of the footer row; omitted, the board has no footer. */
  foot?: string;
  /** Board width: `narrow` 520px (pause), default 720px, `wide` 980px (bracket). */
  size?: 'narrow' | 'wide';
}

/**
 * The beach board on the game overlay host (#1204, approach A: one board style, two hosts). The menu card host is
 * #cardwrap (index.html); this host mounts the same board (panel, ribbon, X, footer: base.css, typography.css,
 * controls.css share their rules between `.cardwrap` and `.board`) wherever an overlay sits today, over a dim.
 */
export function boardHtml(o: BoardOptions): string {
  const titleId = `${o.id}-title`;
  return `<div id="${o.id}" class="board-host" hidden>
    <section class="board${o.size ? ` ${o.size}` : ''}" role="dialog" aria-labelledby="${titleId}">
      <div class="ptitle"><h1 id="${titleId}" data-i18n="${o.titleKey}"></h1></div>
      <div class="board-body">${o.body}</div>
      ${o.close ? closeButton(o.close.id, o.close.labelKey) : ''}
      ${o.foot === undefined ? '' : `<div class="actions board-foot">${o.foot}</div>`}
    </section>
  </div>`;
}
