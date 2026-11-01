import type { ScreenRouter } from './router';
import { $ } from './dom';

/** Live read-only view of the app.js globals the UI components read. Tasks 14/15 extend it. */
export interface SessionView {
  readonly profile: { name: string; color: string; country: string } | null;
  readonly tour: { stage: string; cur: unknown };
  readonly phase: string;
  twoHumans(): boolean;
}

export interface UiContext {
  router: ScreenRouter;
  session: SessionView;
  hasFine: boolean;
  hasCoarse: boolean;
}

export const menuEl = $('menu');
export const menuBtn = $('menubtn');
export const hasFine = matchMedia('(any-pointer:fine)').matches;
export const hasCoarse = matchMedia('(any-pointer:coarse)').matches;
