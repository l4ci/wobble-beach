import type { TextKey } from '../../i18n';
import { closeButton } from './close-button';
import { installTextFit } from './text-fit';

const fitted = new WeakSet<HTMLElement>();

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
  /**
   * Start of the footer row that comes before the body in the DOM, so it keeps a screen's first Tab stop (the bracket's
   * Abbrechen, #1204 T7). Shown at the left of the footer row (board-overlay.css); needs `foot`.
   */
  footStart?: string;
  /** Board width: `narrow` 520px (pause), default 720px, `wide` 980px (bracket). */
  size?: 'narrow' | 'wide';
  /**
   * The host is a native `<dialog>` the caller opens with `showModal()` instead of a routed `<div hidden>`: the browser
   * traps focus, sends Escape as `cancel` and draws it in the top layer, over every other screen (fullscreen offer, #1721).
   */
  modal?: boolean;
  /** Both players' wobbles on the board's top edge (result boards, #2809); `createResultFigures` draws and places them. */
  figures?: boolean;
}

/**
 * The beach board on the game overlay host (#1204, approach A: one board style, two hosts). The menu card host is
 * #cardwrap (index.html); this host mounts the same board (panel, ribbon, X, footer: base.css, typography.css,
 * controls.css share their rules between `.cardwrap` and `.board`) wherever an overlay sits today, over a dim.
 */
export function boardHtml(o: BoardOptions): string {
  const titleId = `${o.id}-title`, labelled = `aria-labelledby="${titleId}"`;
  return `${o.modal ? `<dialog id="${o.id}" class="board-host" ${labelled}>` : `<div id="${o.id}" class="board-host" hidden>`}
    <section class="board${o.size ? ` ${o.size}` : ''}"${o.modal ? '' : ` role="dialog" ${labelled}`}>
      ${o.figures ? '<div class="board-figures" aria-hidden="true"><canvas class="board-figure"></canvas><canvas class="board-figure"></canvas></div>' : ''}
      <div class="ptitle"><h1 id="${titleId}" data-i18n="${o.titleKey}" data-fit data-fit-words></h1></div>
      ${o.footStart === undefined ? '' : `<div class="actions board-foot-start">${o.footStart}</div>`}
      <div class="board-body">${o.body}</div>
      ${o.close ? closeButton(o.close.id, o.close.labelKey) : ''}
      ${o.foot === undefined ? '' : `<div class="actions board-foot">${o.foot}</div>`}
    </section>
  ${o.modal ? '</dialog>' : '</div>'}`;
}

/**
 * Sets a ribbon title that changes per render (the result's "Lena gewinnt!", the online pause states; T6, T8, T11).
 * The static key goes, so a later language pass (applyI18n) keeps the text; the screen writes it again on every render.
 */
export function setBoardTitle(host: HTMLElement, text: string): void {
  const title = host.querySelector<HTMLElement>('.board > .ptitle > h1');
  if (!title) return;
  title.removeAttribute('data-i18n');
  title.textContent = text;
  // The long-title fit starts with the first written title (#3159); the unit tests' DOM doubles have no observers.
  if (typeof ResizeObserver !== 'undefined' && !fitted.has(host)) { fitted.add(host); installTextFit(host); }
}
