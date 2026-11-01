import type { UiContext } from '../context';
import type { ScreenDef } from '../router';
import { $ } from '../dom';

/** `def` is registered with the router by app.js in precedence order (DOM mount order differs). */
export interface ScreenHandle { el: HTMLElement; def: ScreenDef; render(): void }
export type ScreenFactory = (root: HTMLElement, ctx: UiContext) => ScreenHandle;

/** Inserts a screen's markup into `root`, before the card area (#cardwrap) that Task 15 still owns. */
export function insertScreen(root: HTMLElement, id: string, html: string): HTMLElement {
  const anchor = root.querySelector('#cardwrap');
  if (anchor) anchor.insertAdjacentHTML('beforebegin', html);
  else root.insertAdjacentHTML('beforeend', html);
  return $(id);
}
