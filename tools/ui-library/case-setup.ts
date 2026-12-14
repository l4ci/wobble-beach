import type { UiContext } from '../../src/ui/context';
import type { SourceRef } from './types';
import { mountMainMenu } from '../../src/ui/screens/main-menu';
import { mountAppControls } from '../../src/ui/components/app-controls';

/**
 * Shared boot steps of the catalogue cases. Lives outside `cases/` because the manifest globs `cases/*.ts` as case groups.
 */

/** The production home on #menu, registered with the case's router; showing and rendering stay with the caller. */
export function mountHomeMenu(ctx: UiContext, root: HTMLElement = document.getElementById('menu')!): ReturnType<typeof mountMainMenu> {
  const home = mountMainMenu(root, ctx);
  ctx.router.register(home.def, home.el);
  return home;
}

/** The production toolbar on the page body, shown. */
export function showToolbar(ctx: UiContext): ReturnType<typeof mountAppControls> {
  const toolbar = mountAppControls(document.body, ctx);
  toolbar.update({ visible: true });
  return toolbar;
}

/** The card host (#cardwrap) the card screens mount into. */
export const cardRoot = (): HTMLElement => document.getElementById('cardwrap')!;
/** A source reference to a production screen module under src/ui/screens/. */
export const screenSrc = (file: string, symbol: string, selector?: string): SourceRef => ({ file: `src/ui/screens/${file}`, symbol, selector });
/** The note of cases that run a production view over fixture ports. */
export const PORTS_NOTE = 'Production view + fixture ports: handlers run, actions are emitted as events, nothing leaves the frame.';
